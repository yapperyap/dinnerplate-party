(()=>{'use strict';
const filename='dinnerplate-local-html.zip', revision=new URL(document.currentScript.src).search;
function report(message){for(const node of document.querySelectorAll('[data-local-download-status]'))node.textContent=message}
function download(){
 if(window.KIT_OFFLINE){report('You are already using the local version. Keep the whole folder together.');return false}
 const link=document.createElement('a');
 link.href=new URL('offline/'+filename+revision,document.baseURI);
 link.download=filename;
 document.body.append(link);link.click();link.remove();
 report('Download started. Extract the ZIP and use the included local launcher.');return true;
}
window.KitLocalDownload={download};document.addEventListener('click',e=>{if(e.target.closest('[data-download-local]'))download()});
})();
