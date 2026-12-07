export async function copyText(text:string){
  if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);return}
  const element=document.createElement('textarea');element.value=text;element.setAttribute('readonly','');element.style.position='fixed';element.style.opacity='0';document.body.appendChild(element);element.select();const copied=document.execCommand('copy');element.remove();if(!copied)throw new Error('Clipboard is not available in this browser')
}
