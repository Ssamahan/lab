import { createHandler } from './handler.mjs';

Deno.serve(createHandler({
  env: {
    SUPABASE_URL: Deno.env.get('SUPABASE_URL'),
    SUPABASE_ANON_KEY: Deno.env.get('SUPABASE_ANON_KEY'),
    SUPABASE_SERVICE_ROLE_KEY: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
    REPORT_FEED_IMPORT_SECRET: Deno.env.get('REPORT_FEED_IMPORT_SECRET'),
    REPORT_WORKBOOK_SOURCE_APPROVED: Deno.env.get('REPORT_WORKBOOK_SOURCE_APPROVED')
  }
}));
