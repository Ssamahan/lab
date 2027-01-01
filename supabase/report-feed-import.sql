-- Run this additive migration in the app project that owns public.lab_report_months.
-- Candidate staging is service-role-only. A signed-in Admin reviews one month at a
-- time through the trusted lab-auth BFF; this RPC can INSERT missing keys, never UPDATE.

create table if not exists public.lab_report_import_candidates (
  id          uuid primary key default gen_random_uuid(),
  source_hash text not null unique check (source_hash ~ '^[0-9a-f]{64}$'),
  fetched_at  timestamptz not null,
  staged_at   timestamptz not null default now(),
  months      jsonb not null check (jsonb_typeof(months) = 'object'),
  month_hashes jsonb not null default '{}'::jsonb check (jsonb_typeof(month_hashes) = 'object'),
  quality     jsonb not null check (jsonb_typeof(quality) = 'object'),
  privacy     jsonb not null check (jsonb_typeof(privacy) = 'object'),
  decisions   jsonb not null default '{}'::jsonb check (jsonb_typeof(decisions) = 'object'),
  status      text not null default 'pending' check (status in ('pending', 'reviewed')),
  reviewed_at timestamptz,
  reviewed_by text
);

alter table public.lab_report_import_candidates
  add column if not exists month_hashes jsonb not null default '{}'::jsonb;

create index if not exists lab_report_import_candidates_pending_idx
  on public.lab_report_import_candidates (staged_at desc) where status = 'pending';

alter table public.lab_report_import_candidates enable row level security;
revoke all on public.lab_report_import_candidates from public, anon, authenticated;
grant select, insert on public.lab_report_import_candidates to service_role;

-- A rejection follows the exact normalized month document, not an entire batch. This
-- prevents an unchanged rejected month from resurfacing merely because a sibling month
-- was later approved and is no longer in the staging candidate.
create table if not exists public.lab_report_import_rejections (
  ym          text not null check (ym ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  month_hash  text not null check (month_hash ~ '^[0-9a-f]{64}$'),
  candidate_id uuid not null references public.lab_report_import_candidates(id) on delete restrict,
  rejected_at timestamptz not null default now(),
  rejected_by text not null check (length(btrim(rejected_by)) between 1 and 80),
  primary key (ym, month_hash)
);

alter table public.lab_report_import_rejections enable row level security;
revoke all on public.lab_report_import_rejections from public, anon, authenticated;
grant select on public.lab_report_import_rejections to service_role;

-- Candidate content is an immutable source snapshot. The only mutable columns are the
-- per-month decisions/audit fields written by the review RPC below.
create or replace function public.lab_report_import_candidate_immutable()
returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.source_hash is distinct from old.source_hash or
     new.fetched_at is distinct from old.fetched_at or
     new.staged_at is distinct from old.staged_at or
     new.months is distinct from old.months or
     new.month_hashes is distinct from old.month_hashes or
     new.quality is distinct from old.quality or
     new.privacy is distinct from old.privacy then
    raise exception 'report import source snapshot is immutable' using errcode = '55000';
  end if;
  return new;
end $$;

revoke all on function public.lab_report_import_candidate_immutable() from public, anon, authenticated, service_role;
drop trigger if exists lab_report_import_candidate_immutable on public.lab_report_import_candidates;
create trigger lab_report_import_candidate_immutable
  before update on public.lab_report_import_candidates
  for each row execute function public.lab_report_import_candidate_immutable();

create or replace function public.lab_report_feed_count_valid(p_value jsonb)
returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  parsed numeric;
begin
  if jsonb_typeof(p_value) is distinct from 'number' then return false; end if;
  parsed := (p_value::text)::numeric;
  return parsed >= 0 and parsed <= 1000000000 and trunc(parsed) = parsed;
exception when others then
  return false;
end $$;

create or replace function public.lab_report_feed_metric_map_valid(p_map jsonb, p_blood boolean)
returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  metric record;
  field record;
begin
  if jsonb_typeof(p_map) is distinct from 'object' then return false; end if;
  for metric in select key, value from jsonb_each(p_map) loop
    if p_blood then
      if metric.key not in ('A-', 'A+', 'AB-', 'AB+', 'B-', 'B+', 'O-', 'O+') then return false; end if;
    elsif metric.key !~* '^([a-z][a-z0-9]{0,40}|auto:[a-z0-9-]{1,60})$' then
      return false;
    end if;
    if jsonb_typeof(metric.value) is distinct from 'object' then return false; end if;
    for field in select key, value from jsonb_each(metric.value) loop
      if field.key !~ '^(pos|neg|a0|a1|a2|total|open|req|recv|used|expired|returned)$' or
         not public.lab_report_feed_count_valid(field.value) then
        return false;
      end if;
    end loop;
  end loop;
  return true;
end $$;

create or replace function public.lab_report_feed_review_item_valid(p_item jsonb)
returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  item_field record;
begin
  if jsonb_typeof(p_item) is distinct from 'object' or
     jsonb_typeof(p_item->'kind') is distinct from 'string' or
     p_item->>'kind' not in ('total-mismatch', 'source-warning') then
    return false;
  end if;
  if exists (
    select 1 from jsonb_object_keys(p_item) as keys(key)
    where key not in ('kind','lineId','pos','neg','sourceTotal','calculated','under5','over5','sourceRow')
  ) then return false; end if;
  if p_item ? 'lineId' and
     (jsonb_typeof(p_item->'lineId') is distinct from 'string' or
      p_item->>'lineId' !~* '^([a-z][a-z0-9]{0,40}|auto:[a-z0-9-]{1,60})$') then
    return false;
  end if;
  for item_field in select key, value from jsonb_each(p_item) loop
    if item_field.key not in ('kind','lineId') and
       not public.lab_report_feed_count_valid(item_field.value) then
      return false;
    end if;
  end loop;
  return true;
end $$;

create or replace function public.lab_report_feed_month_valid(p_month_key text, p_month jsonb)
returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  meta jsonb;
  population jsonb;
  review_item jsonb;
  field_name text;
  source_status text;
  needs_review boolean;
  source_month text;
begin
  if p_month_key !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' or
     jsonb_typeof(p_month) is distinct from 'object' or
     not (p_month ?& array['month','meta','values','blood','sourceReview']) then
    return false;
  end if;
  if exists (
    select 1 from jsonb_object_keys(p_month) as keys(key)
    where key not in ('month','meta','values','blood','sourceReview','population')
  ) then return false; end if;
  if p_month->>'month' is distinct from p_month_key then return false; end if;

  meta := p_month->'meta';
  if jsonb_typeof(meta) is distinct from 'object' or
     not (meta ?& array['source','tab','sourceStatus','rowCount','sourceWarningCount','unmappedCount','unclearCount']) then
    return false;
  end if;
  if exists (
    select 1 from jsonb_object_keys(meta) as keys(key)
    where key not in ('source','tab','sourceStatus','rowCount','sourceWarningCount','unmappedCount',
      'unclearCount','duplicateTabs','catchment','monthIdentitySource','yearCell','monthCell',
      'tabMonth','populationAmbiguous','populationChangeCount')
  ) then return false; end if;
  if meta->>'source' is distinct from 'District monthly workbook' or
     meta->>'tab' is distinct from ('month:' || p_month_key) then return false; end if;
  source_status := meta->>'sourceStatus';
  if source_status not in ('ok','partial') then return false; end if;
  foreach field_name in array array['rowCount','sourceWarningCount','unmappedCount','unclearCount'] loop
    if not public.lab_report_feed_count_valid(meta->field_name) then return false; end if;
  end loop;
  foreach field_name in array array['duplicateTabs','catchment','populationChangeCount'] loop
    if meta ? field_name and not public.lab_report_feed_count_valid(meta->field_name) then return false; end if;
  end loop;
  if meta ? 'monthIdentitySource' and
     meta->>'monthIdentitySource' not in ('identification','tab-name','manual') then return false; end if;
  foreach field_name in array array['yearCell','monthCell'] loop
    if meta ? field_name and meta->field_name <> 'null'::jsonb and
       (jsonb_typeof(meta->field_name) is distinct from 'string' or
        meta->>field_name !~ '^[A-Z]{1,3}[1-9][0-9]{0,6}$') then
      return false;
    end if;
  end loop;
  if meta ? 'tabMonth' and meta->'tabMonth' <> 'null'::jsonb and
     (jsonb_typeof(meta->'tabMonth') is distinct from 'string' or
      meta->>'tabMonth' !~ '^[0-9]{4}-(0[1-9]|1[0-2])$') then
    return false;
  end if;
  if meta ? 'populationAmbiguous' and
     (jsonb_typeof(meta->'populationAmbiguous') is distinct from 'boolean' or
      meta->>'populationAmbiguous' is distinct from 'true') then
    return false;
  end if;
  if not public.lab_report_feed_metric_map_valid(p_month->'values', false) or
     not public.lab_report_feed_metric_map_valid(p_month->'blood', true) or
     jsonb_typeof(p_month->'sourceReview') is distinct from 'array' then
    return false;
  end if;
  if jsonb_array_length(p_month->'sourceReview') <> (meta->>'sourceWarningCount')::integer then
    return false;
  end if;
  for review_item in select value from jsonb_array_elements(p_month->'sourceReview') loop
    if not public.lab_report_feed_review_item_valid(review_item) then return false; end if;
  end loop;

  if p_month ? 'population' then
    population := p_month->'population';
    if jsonb_typeof(population) is distinct from 'object' or
       not (population ?& array['value','sourceCell','tab','status']) then return false; end if;
    if exists (
      select 1 from jsonb_object_keys(population) as keys(key)
      where key not in ('value','sourceCell','tab','status','sourceMonth')
    ) then return false; end if;
    if jsonb_typeof(population->'tab') is distinct from 'string' or
       population->>'tab' is distinct from ('month:' || p_month_key) or
       jsonb_typeof(population->'status') is distinct from 'string' then return false; end if;
    if population->'sourceCell' <> 'null'::jsonb and
       (jsonb_typeof(population->'sourceCell') is distinct from 'string' or
        population->>'sourceCell' !~ '^[A-Z]{1,3}[1-9][0-9]{0,6}$') then return false; end if;
    if population->>'status' = 'missing' then
      if population->'value' <> 'null'::jsonb or population ? 'sourceMonth' then return false; end if;
    else
      if not public.lab_report_feed_count_valid(population->'value') or
         jsonb_typeof(population->'sourceCell') is distinct from 'string' or
         population->>'sourceCell' !~ '^[A-Z]{1,3}[1-9][0-9]{0,6}$' then return false; end if;
      if population->>'status' = 'stated' then
        if population ? 'sourceMonth' then return false; end if;
      elsif population->>'status' = 'carried' then
        if jsonb_typeof(population->'sourceMonth') is distinct from 'string' then return false; end if;
        source_month := population->>'sourceMonth';
        if source_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' or source_month = p_month_key then return false; end if;
        if not (source_month < p_month_key or
            (substring(p_month_key from 6 for 2) = '01' and
             substring(source_month from 1 for 4) = substring(p_month_key from 1 for 4) and
             substring(source_month from 6 for 2) >= '02')) then return false; end if;
      else
        return false;
      end if;
    end if;
    if meta ? 'catchment' and meta->'catchment' is distinct from population->'value' then return false; end if;
  end if;

  needs_review := (meta->>'sourceWarningCount')::integer > 0 or
    (meta->>'unmappedCount')::integer > 0 or (meta->>'unclearCount')::integer > 0 or
    coalesce((meta->>'duplicateTabs')::integer, 0) > 0 or
    meta->>'populationAmbiguous' = 'true' or
    coalesce((meta->>'populationChangeCount')::integer, 0) > 0 or
    meta->>'monthIdentitySource' = 'manual' or
    (meta->>'tabMonth' is not null and meta->>'tabMonth' <> p_month_key);
  if needs_review and source_status is distinct from 'partial' then return false; end if;
  if not needs_review and source_status is distinct from 'ok' then return false; end if;
  return true;
exception when others then
  return false;
end $$;

create or replace function public.lab_report_feed_candidate_valid(p_months jsonb, p_privacy jsonb, p_quality jsonb)
returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  item record;
  month_count integer;
  partial_count integer := 0;
  warning_count numeric := 0;
  unmapped_count numeric := 0;
  unclear_count numeric := 0;
  privacy_ambiguous numeric;
  privacy_status text;
  quality_status text;
  issue_count numeric;
begin
  if jsonb_typeof(p_months) is distinct from 'object' or
     jsonb_typeof(p_privacy) is distinct from 'object' or
     jsonb_typeof(p_quality) is distinct from 'object' then return false; end if;
  month_count := (select count(*) from jsonb_object_keys(p_months) as entries(key));
  if month_count < 1 or month_count > 120 then return false; end if;
  if exists (select 1 from jsonb_object_keys(p_privacy) as keys(key)
      where key not in ('status','patientIdentifierFindings','ambiguousLabelFindings','rawCellsIncluded')) or
     not (p_privacy ?& array['status','patientIdentifierFindings','ambiguousLabelFindings','rawCellsIncluded']) or
     not public.lab_report_feed_count_valid(p_privacy->'patientIdentifierFindings') or
     (p_privacy->>'patientIdentifierFindings')::numeric <> 0 or
     not public.lab_report_feed_count_valid(p_privacy->'ambiguousLabelFindings') or
     p_privacy->'rawCellsIncluded' <> 'false'::jsonb then return false; end if;
  privacy_ambiguous := (p_privacy->>'ambiguousLabelFindings')::numeric;
  privacy_status := p_privacy->>'status';
  if (privacy_ambiguous > 0 and privacy_status is distinct from 'review-required') or
     (privacy_ambiguous = 0 and privacy_status is distinct from 'screened') then
    return false;
  end if;
  if exists (select 1 from jsonb_object_keys(p_quality) as keys(key)
      where key not in ('status','months','partialMonths','issueCount','warningCount','unmappedCount','unclearCount')) or
     not (p_quality ?& array['status','months','partialMonths','issueCount','warningCount','unmappedCount','unclearCount']) then
    return false;
  end if;
  if not public.lab_report_feed_count_valid(p_quality->'months') or
     not public.lab_report_feed_count_valid(p_quality->'partialMonths') or
     not public.lab_report_feed_count_valid(p_quality->'issueCount') or
     not public.lab_report_feed_count_valid(p_quality->'warningCount') or
     not public.lab_report_feed_count_valid(p_quality->'unmappedCount') or
     not public.lab_report_feed_count_valid(p_quality->'unclearCount') then return false; end if;
  quality_status := p_quality->>'status';
  if quality_status not in ('complete','review-required') then return false; end if;

  for item in select key, value from jsonb_each(p_months) loop
    if not public.lab_report_feed_month_valid(item.key, item.value) then return false; end if;
    if item.value->'meta'->>'sourceStatus' = 'partial' then partial_count := partial_count + 1; end if;
    warning_count := warning_count + (item.value->'meta'->>'sourceWarningCount')::numeric;
    unmapped_count := unmapped_count + (item.value->'meta'->>'unmappedCount')::numeric;
    unclear_count := unclear_count + (item.value->'meta'->>'unclearCount')::numeric;
  end loop;
  issue_count := (p_quality->>'issueCount')::numeric;
  if (p_quality->>'months')::numeric < month_count or
     (p_quality->>'partialMonths')::numeric < partial_count or
     (p_quality->>'partialMonths')::numeric > (p_quality->>'months')::numeric or
     (p_quality->>'warningCount')::numeric < warning_count or
     (p_quality->>'unmappedCount')::numeric < unmapped_count or
     (p_quality->>'unclearCount')::numeric < unclear_count then return false; end if;
  if (((p_quality->>'partialMonths')::numeric > 0 or issue_count > 0 or privacy_ambiguous > 0) and quality_status is distinct from 'review-required') or
     ((p_quality->>'partialMonths')::numeric = 0 and issue_count = 0 and privacy_ambiguous = 0 and quality_status is distinct from 'complete') then
    return false;
  end if;
  return true;
exception when others then
  return false;
end $$;

create or replace function public.lab_report_feed_month_hashes_valid(p_months jsonb, p_month_hashes jsonb)
returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  item record;
  months_count integer;
  hashes_count integer;
begin
  if jsonb_typeof(p_months) is distinct from 'object' or
     jsonb_typeof(p_month_hashes) is distinct from 'object' then return false; end if;
  months_count := (select count(*) from jsonb_object_keys(p_months) as entries(key));
  hashes_count := (select count(*) from jsonb_object_keys(p_month_hashes) as entries(key));
  if months_count < 1 or months_count <> hashes_count then return false; end if;
  for item in select key from jsonb_each(p_months) loop
    if not (p_month_hashes ? item.key) or
       jsonb_typeof(p_month_hashes->item.key) is distinct from 'string' or
       p_month_hashes->>item.key !~ '^[0-9a-f]{64}$' then return false; end if;
  end loop;
  return true;
exception when others then
  return false;
end $$;

revoke all on function public.lab_report_feed_count_valid(jsonb) from public, anon, authenticated, service_role;
revoke all on function public.lab_report_feed_metric_map_valid(jsonb, boolean) from public, anon, authenticated, service_role;
revoke all on function public.lab_report_feed_review_item_valid(jsonb) from public, anon, authenticated, service_role;
revoke all on function public.lab_report_feed_month_valid(text, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.lab_report_feed_candidate_valid(jsonb, jsonb, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.lab_report_feed_month_hashes_valid(jsonb, jsonb) from public, anon, authenticated, service_role;

-- The earlier un-deployed draft used the four-argument form. Drop it so a re-apply
-- cannot leave behind a weaker overload that omits the source-hash compare.
drop function if exists public.lab_report_review_candidate(uuid, text[], text, text);
create or replace function public.lab_report_review_candidate(
  p_candidate_id uuid,
  p_source_hash text,
  p_month_keys text[],
  p_decision text,
  p_reviewed_by text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  candidate public.lab_report_import_candidates%rowtype;
  month_key text;
  month_doc jsonb;
  v_month_hash text;
  inserted_ym text;
  month_decision text;
  previously_rejected boolean;
  decisions_next jsonb;
  published text[] := array[]::text[];
  existing text[] := array[]::text[];
  rejected text[] := array[]::text[];
  all_reviewed boolean;
  reviewer text;
begin
  if p_candidate_id is null or p_source_hash is null or p_source_hash !~ '^[0-9a-f]{64}$' or
      p_month_keys is null or cardinality(p_month_keys) < 1 or cardinality(p_month_keys) > 120 or
      p_decision is null or p_decision not in ('approve', 'reject') or
      p_reviewed_by is null or length(btrim(p_reviewed_by)) < 1 or
      length(p_reviewed_by) > 80 or p_reviewed_by ~ '[[:cntrl:]]' then
    raise exception 'invalid report review request' using errcode = '22023';
  end if;
  if (select count(distinct keys.month_key) from unnest(p_month_keys) as keys(month_key)) <> cardinality(p_month_keys) then
    raise exception 'duplicate report month' using errcode = '22023';
  end if;

  select * into candidate
    from public.lab_report_import_candidates
    where id = p_candidate_id
    for update;
  if not found then
    raise exception 'report candidate not found' using errcode = 'P0002';
  end if;
  if candidate.source_hash is distinct from p_source_hash then
    raise exception 'report candidate changed since review' using errcode = '40001';
  end if;
  if candidate.status = 'reviewed' then
    return jsonb_build_object('status', 'reviewed', 'decisions', candidate.decisions,
      'published_months', '[]'::jsonb, 'already_present_months', '[]'::jsonb,
      'rejected_months', '[]'::jsonb);
  end if;
  if not public.lab_report_feed_candidate_valid(candidate.months, candidate.privacy, candidate.quality) or
     not public.lab_report_feed_month_hashes_valid(candidate.months, candidate.month_hashes) then
    raise exception 'report candidate failed privacy, aggregate, or month-hash validation' using errcode = '42501';
  end if;
  if jsonb_typeof(candidate.decisions) is distinct from 'object' then
    raise exception 'report candidate decisions are invalid' using errcode = '22023';
  end if;
  reviewer := left(btrim(p_reviewed_by), 80);
  decisions_next := candidate.decisions;

  foreach month_key in array p_month_keys loop
    if month_key !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' or not (candidate.months ? month_key) then
      raise exception 'month is not in the candidate' using errcode = '22023';
    end if;
    if decisions_next ? month_key then
      continue;
    end if;
    month_doc := candidate.months->month_key;
    v_month_hash := candidate.month_hashes->>month_key;
    select exists (
      select 1 from public.lab_report_import_rejections as rejection
      where rejection.ym = month_key and rejection.month_hash = v_month_hash
    ) into previously_rejected;

    if p_decision = 'reject' then
      insert into public.lab_report_import_rejections(ym, month_hash, candidate_id, rejected_by)
        values (month_key, v_month_hash, p_candidate_id, reviewer)
        on conflict (ym, month_hash) do nothing;
      month_decision := 'rejected';
      rejected := array_append(rejected, month_key);
    elsif previously_rejected then
      month_decision := 'rejected';
      rejected := array_append(rejected, month_key);
    else
      inserted_ym := null;
      insert into public.lab_report_months (ym, data, updated_by)
        values (month_key, month_doc, 'Reviewed workbook import by ' || reviewer)
        on conflict (ym) do nothing
        returning ym into inserted_ym;
      if inserted_ym is null then
        month_decision := 'already-exists';
        existing := array_append(existing, month_key);
      else
        month_decision := 'published';
        published := array_append(published, month_key);
      end if;
    end if;

    decisions_next := decisions_next || jsonb_build_object(month_key, jsonb_build_object(
      'decision', month_decision,
      'reviewed_at', now(),
      'reviewed_by', reviewer
    ));
  end loop;

  select not exists (
    select 1 from jsonb_object_keys(candidate.months) as entries(month_key)
    where not (decisions_next ? entries.month_key)
  ) into all_reviewed;

  update public.lab_report_import_candidates
    set decisions = decisions_next,
        status = case when all_reviewed then 'reviewed' else 'pending' end,
        reviewed_at = case when all_reviewed then now() else null end,
        reviewed_by = case when all_reviewed then reviewer else null end
    where id = p_candidate_id;

  return jsonb_build_object(
    'status', case when all_reviewed then 'reviewed' else 'pending' end,
    'published_months', to_jsonb(published),
    'already_present_months', to_jsonb(existing),
    'rejected_months', to_jsonb(rejected),
    'decisions', decisions_next
  );
end $$;

revoke all on function public.lab_report_review_candidate(uuid, text, text[], text, text)
  from public, anon, authenticated;
grant execute on function public.lab_report_review_candidate(uuid, text, text[], text, text)
  to service_role;
