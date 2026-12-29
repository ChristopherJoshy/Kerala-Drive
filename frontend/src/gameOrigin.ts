// Only game services and streamed map data move off the frontend origin.
export function gameURL(path:string,origin=import.meta.env?.VITE_GAME_ORIGIN):string{
 if(!origin||!/^\/(?:tiles\/|infill\/|cover\/|baked\/|elevation\.bin$|hospitals\.json$|world$)/.test(path))return path
 return new URL(path,origin).href
}
