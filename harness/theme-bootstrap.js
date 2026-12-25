'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'../assets/js/core/theme-bootstrap.js'),'utf8');
function resolveTheme(saved,dark){
  const values=new Map(Object.entries(saved||{}));
  const attrs={};
  const window={
    localStorage:{getItem:key=>values.has(key)?values.get(key):null},
    matchMedia:()=>({matches:!!dark})
  };
  const document={documentElement:{setAttribute:(key,value)=>{attrs[key]=value;}}};
  vm.runInNewContext(source,{window,document});
  return attrs['data-theme'];
}

assert.equal(resolveTheme({},false),'porcelain','a light or unset device starts in Porcelain');
assert.equal(resolveTheme({},true),'ink','a device requesting dark starts in Ink');
assert.equal(resolveTheme({'labSystems.theme.v1':'ink'},false),'ink','an explicit saved Ink preference is honored');
assert.equal(resolveTheme({'labSystems.theme.v1':'porcelain'},true),'porcelain','an explicit saved Porcelain preference is honored');
assert.equal(resolveTheme({'labSystems.v1':JSON.stringify({settings:{theme:'ink'},meta:{themeChosen:true}})},false),'ink',
  'a saved explicit theme is applied before CSS on the first upgraded load');
assert.equal(resolveTheme({'labSystems.v1':JSON.stringify({settings:{theme:'ink'},meta:{themeChosen:false}})},false),'porcelain',
  'a legacy untouched Ink default follows the device instead of forcing dark mode');
assert.equal(resolveTheme({'labSystems.v1':JSON.stringify({settings:{theme:'auto'},meta:{}})},true),'ink',
  'the stored Auto preference follows the device');

const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
assert.match(html,/<html lang="en" data-theme="porcelain"/,'the no-script fallback is light');
assert(html.indexOf('assets/js/core/theme-bootstrap.js')<html.indexOf('assets/css/tokens.css'),
  'the theme bootstrap runs before any stylesheet can paint the page');
console.log('Theme bootstrap: 9 checks passed');
