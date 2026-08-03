import fs from 'fs';
let code = fs.readFileSync('src/components/admin/AdminPortal.tsx', 'utf8');

code = code.replace(
  /className=\{`max-w-\[85%\] rounded-2xl px-3\.5 py-2 text-xs shadow-md/g,
  'className={`relative group max-w-[85%] rounded-2xl px-3.5 py-2 text-xs shadow-md'
);
code = code.replace(
  /className=\{`max-w-\[70%\] rounded-2xl px-4 py-2\.5 shadow-md text-xs/g,
  'className={`relative group max-w-[70%] rounded-2xl px-4 py-2.5 shadow-md text-xs'
);

fs.writeFileSync('src/components/admin/AdminPortal.tsx', code, 'utf8');
console.log('Done AdminPortal2');
