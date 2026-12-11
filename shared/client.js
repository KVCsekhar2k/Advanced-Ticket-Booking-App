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
let checkoutScript;
async function loadCheckout() {
  if (window.Razorpay) return;
  checkoutScript ??= new Promise((resolve,reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = resolve;
    script.onerror = () => {
      checkoutScript = undefined;
      reject(new Error('Could not load checkout'));
    };
    document.head.append(script);
  });
  return checkoutScript;
}
export async function checkout(path,body) {
  await loadCheckout();
  const order = await api(path,{method:'POST',body});
  const result = await new Promise((resolve,reject) => {
    const widget = new window.Razorpay({
      key:order.key,amount:order.amount,currency:order.currency,order_id:order.orderId,name:'SeatBooking',
      handler:resolve,modal:{ondismiss:() => reject(new Error('Checkout closed'))}
    });
    widget.on('payment.failed',() => reject(new Error('Payment failed')));
    widget.open();
  });
  return api('/payments/verify',{method:'POST',body:{
    orderId:result.razorpay_order_id,paymentId:result.razorpay_payment_id,signature:result.razorpay_signature
  }});
}
