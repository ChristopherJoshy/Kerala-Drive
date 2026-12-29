const key='kerala_driver='

export function driverName(value:string){
 const name=value.normalize('NFC').trim().replace(/ +/g,' ')
 return Array.from(name).length<=20&&/^[\p{L}\p{Nd}\p{M} ._-]+$/u.test(name)&&/[\p{L}\p{Nd}]/u.test(name)?name:''
}

export function chooseName(current=''):Promise<string>{
 if(!current){
  try{
   const cookie=document.cookie.split('; ').find(c=>c.startsWith(key))
   const saved=cookie&&driverName(decodeURIComponent(cookie.slice(key.length)))
   if(saved)return Promise.resolve(saved)
  }catch{/* A malformed or disabled cookie must not block entry. */}
 }
 const dialog=document.querySelector<HTMLDialogElement>('#identity')!
 const form=document.querySelector<HTMLFormElement>('#driverForm')!
 const input=document.querySelector<HTMLInputElement>('#username')!
 input.value=current
 input.setCustomValidity('')
 input.oninput=()=>input.setCustomValidity('')
 document.querySelector('#join')!.firstChild!.textContent=current?'Save name ':'Start driving '
 return new Promise(resolve=>{
  dialog.oncancel=e=>{
   if(!current)e.preventDefault()
   else resolve(current)
  }
  form.onsubmit=e=>{
   e.preventDefault()
   const name=driverName(input.value)
   if(!name){
    input.setCustomValidity('Use 1–20 characters with a letter or number. Spaces, periods, hyphens and underscores are allowed.')
    input.reportValidity()
    return
   }
   try{
    document.cookie=key+encodeURIComponent(name)+'; Path=/; Max-Age=31536000; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'')
   }catch{/* Continue for this session when storage is blocked. */}
   dialog.close()
   resolve(name)
  }
  dialog.showModal()
  if(current)input.select()
 })
}
