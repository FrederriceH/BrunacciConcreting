import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
const required=['CLOUDFLARE_API_TOKEN','CLOUDFLARE_ACCOUNT_ID','ADMIN_PASSWORD','SESSION_SECRET','BRUNACCI_ACCOUNT_EMAIL'];
for(const key of required)if(!process.env[key])throw Error('Missing '+key);
if(process.env.ADMIN_PASSWORD.length<12||process.env.SESSION_SECRET.length<32)throw Error('Use a password of at least 12 characters and a random session secret of at least 32.');
if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(process.env.BRUNACCI_ACCOUNT_EMAIL))throw Error('Check the account email.');
const config=JSON.parse(readFileSync('wrangler.jsonc','utf8'));
config.vars.ACCOUNT_EMAIL=process.env.BRUNACCI_ACCOUNT_EMAIL;
config.vars.EMAIL_FROM=process.env.BRUNACCI_EMAIL_FROM||'';
writeFileSync('wrangler.jsonc',JSON.stringify(config,null,2));
config.vars.WEB_ORIGIN='https://'+String(process.env.GITHUB_REPOSITORY_OWNER||'FrederriceH').toLowerCase()+'.github.io';
writeFileSync('wrangler.jsonc',JSON.stringify(config,null,2));
const run=args=>execFileSync('npx',['wrangler',...args],{stdio:'inherit',env:process.env});
const deployed=execFileSync('npx',['wrangler','deploy'],{encoding:'utf8',env:process.env});console.log(deployed);
const apiBase=deployed.match(/https:\/\/brunacci-concreting\.[a-z0-9-]+\.workers\.dev/)?.[0];
run(['d1','migrations','apply','brunacci','--remote']);
const secrets={ADMIN_PASSWORD:process.env.ADMIN_PASSWORD,SESSION_SECRET:process.env.SESSION_SECRET};
if(process.env.RESEND_API_KEY)secrets.RESEND_API_KEY=process.env.RESEND_API_KEY;
const result=spawnSync('npx',['wrangler','secret','bulk'],{input:JSON.stringify(secrets),stdio:['pipe','inherit','inherit'],env:process.env});
if(result.status!==0)throw Error('Setting account secrets failed. Check the deployment log.');
if(apiBase&&process.env.GITHUB_TOKEN&&process.env.GITHUB_REPOSITORY){
 writeFileSync('public/config.json',JSON.stringify({apiBase})+'\n');
 execFileSync('git',['config','user.name','github-actions[bot]']);
 execFileSync('git',['config','user.email','41898282+github-actions[bot]@users.noreply.github.com']);
 execFileSync('git',['add','public/config.json']);
 const diff=spawnSync('git',['diff','--cached','--quiet']);
 if(diff.status!==0){execFileSync('git',['commit','-m','Connect GitHub app to private backup server'],{stdio:'inherit'});execFileSync('git',['push','origin','HEAD:main'],{stdio:'inherit'});}
 const response=await fetch('https://api.github.com/repos/'+process.env.GITHUB_REPOSITORY+'/actions/workflows/pages.yml/dispatches',{method:'POST',headers:{Authorization:'Bearer '+process.env.GITHUB_TOKEN,Accept:'application/vnd.github+json','Content-Type':'application/json'},body:JSON.stringify({ref:'main'})});
 if(!response.ok)throw Error('Backup is deployed. Run Publish phone app manually to publish the connection setting.');
 console.log('Backup server connected. The Home Screen app stays at its GitHub Pages URL.');
}else console.log('Set public/config.json apiBase to the Worker URL, then publish GitHub Pages.');

