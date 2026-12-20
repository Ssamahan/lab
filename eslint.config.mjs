export default [{
  files: ['assets/js/modules/{report,quality,dash,eqa,roster,samples,training}.js', 'assets/js/modules/security.js', 'assets/js/core/{sheets,store,private-names}.js', 'assets/js/core/{auth,crypto,sync,shell}.js', 'assets/js/core/watchdog.js', 'harness/{persistence165,browser-population153,browser-design165,browser-private-results166}.js', 'harness/{temperature163,browser-temperature163,weekly164,browser-weekly164,weekroster68}.js', 'harness/browser-preview165.cjs', 'harness/{population153,quality153,eqa_layout161,browser-eqa-layout161,cqi_sort162}.js', 'harness/{training-trainer220,training-booking223,training-audience224,admin-mfa-cutover217}.js', 'harness/staff-read189.cjs', 'harness/ui-confirm.js', 'harness/revenue-dashboard-first.js'],
  languageOptions: { ecmaVersion: 2022, sourceType: 'script' },
  rules: { 'no-dupe-keys': 'error', 'no-unreachable': 'error', 'no-constant-condition': ['error', { checkLoops: false }] }
}, {
  files: ['scripts/build-lab-preview.mjs', 'harness/preview165.mjs'],
  languageOptions: { ecmaVersion: 2022, sourceType: 'module' },
  rules: { 'no-dupe-keys': 'error', 'no-unreachable': 'error', 'no-constant-condition': ['error', { checkLoops: false }] }
}];
