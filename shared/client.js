import { useEffect, useState } from 'react';

export async function api(path,{method = 'GET',body,signal} = {}) {
  const response = await fetch('/api'+path,{
    method,signal,credentials:'same-origin',
    headers:body ? {'content-type':'application/json'} : undefined,
    body:body ? JSON.stringify(body) : undefined
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error ?? 'Request failed'),{status:response.status});
  return data;
}
export const money = value => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(Number(value)/100);
export const utc = value => Date.parse(value.replace(' ','T')+(value.endsWith('Z') ? '' : 'Z'));
export const when = value => new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short'}).format(utc(value));
export function useRequest(path,version = 0) {
  const [state,set] = useState({});
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    set(previous => previous.path === path ? previous : {path,loading:true});
    api(path,{signal:controller.signal}).then(data => {
      if (!controller.signal.aborted) set({path,data});
    }).catch(error => {
      if (!controller.signal.aborted) set({path,error});
    });
    return () => controller.abort();
  },[path,version]);
  return state.path === path ? state : {loading:!!path};
}
