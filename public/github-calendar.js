// Calendar results live in the private backup repository. No mailbox credentials reach the browser.
export async function readCalendarStatus(repository){
 try{const f=await repository.call(repository.fileURL('calendar/status.json'));
 const text=f.encoding==='none'?await(await repository.call(repository.fileURL('calendar/status.json'),{},true)).text():new TextDecoder().decode(Uint8Array.from(atob(f.content.replace(/\s/g,'')),c=>c.charCodeAt(0)));
 const result=JSON.parse(text);if(result.format!=='brunacci-calendar-v1'||!Array.isArray(result.invitations)||!Array.isArray(result.feeds))throw Error('Invalid calendar status.');return result;
 }catch(e){if(e.status===404)return {invitations:[],feeds:[],issue:'Waiting for GitHub calendar setup and its first run.'};throw e;}
}
