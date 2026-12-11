import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {FiActivity,FiCalendar,FiCreditCard,FiGrid,FiLogOut,FiMapPin,FiSettings,FiUsers} from 'react-icons/fi';
import {api,money,useRequest,utc,when} from '../shared/client.js';
import {AccountForm,Status} from '../shared/ui.jsx';
import '../shared/style.css';

const sections = [
  ['Overview',FiGrid,[['dashboard','Dashboard']]],
  ['Catalog',FiCalendar,[['movies','Telugu Movies'],['events','Events'],['concerts','Concerts'],['schedules','Schedules']]],
  ['Venues',FiMapPin,[['venues','Venues'],['halls','Halls and seats']]],
  ['Transactions',FiCreditCard,[['reservations','Reservations'],['bookings','Bookings'],['payments','Payments'],['wallet-transactions','Wallet ledger']]],
  ['People',FiUsers,[['users','Customers'],['tickets','Ticket validation']]],
  ['Operations',FiSettings,[['reports','Reports'],['audit-logs','Audit log'],['settings','Settings'],['health','System health']]]
];
const labels = Object.fromEntries(sections.flatMap(([, ,links]) => links));
const categories = ['movies','events','concerts'];
const readPage = () => Object.hasOwn(labels,location.hash.slice(1)) ? location.hash.slice(1) : 'dashboard';
const formatLabel = key => key.replaceAll('_',' ').replace(/^./,char => char.toUpperCase());
function App() {
  const [version,refresh] = useState(0);
  const [page,setPage] = useState(readPage);
  const [error,fail] = useState('');
  const session = useRequest('/users/profile',version);
  useEffect(() => {
    const handle = () => setPage(readPage());
    addEventListener('hashchange',handle);
    return () => removeEventListener('hashchange',handle);
  },[]);
  if (session.loading) return <main className="shell"><Status request={session}/></main>;
  if (!session.data) return <main className="shell account"><a className="brand" href="/">seatbooking<span>.</span></a>
    <AccountForm onDone={() => refresh(n => n+1)}/>{session.error?.status !== 401 && <Status request={session}/>}</main>;
  async function logout() {
    try { await api('/auth/logout',{method:'POST'}); refresh(n => n+1); }
    catch (e) { fail(e.message); }
  }
  if (session.data.role !== 'admin') return <main className="shell section">
    <h1>Administrator access required</h1><p>Signed in as {session.data.email}.</p>
    <button onClick={logout}>Sign out</button>{error && <p role="alert">{error}</p>}
  </main>;
  return <div className="admin-layout">
    <aside>
      <a className="brand" href="#dashboard">seatbooking<span>.</span></a>
      <nav aria-label="Admin navigation">{sections.map(([title,Icon,links]) => <section key={title}>
        <h2><Icon/> {title}</h2>{links.map(([id,label]) =>
          <a key={id} href={'#'+id} className={id === page ? 'current' : ''} aria-current={id === page ? 'page' : undefined}>{label}</a>)}
      </section>)}</nav>
    </aside>
    <main><div className="split admin-bar"><a href="/">Customer site</a><button onClick={logout}><FiLogOut/> Sign out</button></div>
      {error && <p role="alert" className="error">{error}</p>}
      <h1>{labels[page]}</h1><Module key={page} page={page}/>
    </main>
  </div>;
}
function Module({page}) {
  const [version,refresh] = useState(0);
  const [offset,setOffset] = useState(0);
  const [editing,edit] = useState(null);
  const request = useRequest(page === 'tickets' ? null : '/admin/'+page+'?offset='+offset,version);
  const rows = request.data;
  const reload = () => refresh(v => v+1);
  if (page === 'dashboard') return <Dashboard request={request}/>;
  if (page === 'tickets') return <TicketCheck/>;
  if (page === 'reports') return <Reports request={request}/>;
  if (page === 'health') return <><Status request={request}/>{rows && <div className="panel"><p><FiActivity/> API ready</p>
    <p>MySQL {rows.mysql ? 'connected' : 'unavailable'}</p><p>Redis {rows.redis ? 'connected' : 'unavailable'}</p></div>}</>;
  if (page === 'settings') return <><Status request={request}/>{rows && <Operation
    title="Booking policy" fields={[
      ['cancellationMinutes','Cancellation cutoff in minutes','number',rows.find(row => row.name === 'cancellation_minutes')?.value],
      ['holdSeconds','Hold seconds (0 uses server default)','number',rows.find(row => row.name === 'hold_seconds')?.value],
      ['maxSeats','Maximum seats per hold','number',rows.find(row => row.name === 'max_seats')?.value]
    ]}
    path="/admin/settings" method="PATCH" onDone={reload}/>}</>;
  const listing = categories.includes(page);
  const mutation = ({
    venues:[['name','Venue name'],['city','City'],['address','Address']],
    halls:[['name','Hall name'],['venueId','Venue ID','number']]
  })[page];
  const done = () => { edit(null); reload(); };
  return <>
    {listing && <ListingForm key={editing?.id ?? 'new'} category={page} item={editing} onDone={done} onCancel={() => edit(null)}/>}
    {page === 'schedules' && <ShowForm key={editing?.id ?? 'new'} item={editing} onDone={done} onCancel={() => edit(null)}/>}
    {mutation && <Operation title={page === 'venues' ? 'Create venue' : 'Create hall'}
      fields={mutation} path={'/admin/'+page} onDone={reload}/>}
    {page === 'halls' && <Operation title="Add a row of seats" fields={[
      ['hallId','Hall ID','number'],['row','Row label'],['first','First seat number','number',1],['count','Number of seats','number']
    ]} path={data => '/admin/halls/'+data.hallId+'/seats'} onDone={reload}/>}
    <Status request={request} empty="No records to display."/>
    {rows?.length > 0 && <Table rows={rows} render={listing || page === 'schedules' ? row => <button disabled={page === 'schedules' && utc(row.starts_at) <= Date.now()} onClick={() => edit(row)}>Edit</button> :
      page === 'users' ? row => row.role === 'customer' && <RecordAction
        label={row.active ? 'Disable' : 'Enable'} path={'/admin/users/'+row.id+'/status'} body={{active:!row.active}} onDone={reload}/> : null}/>}
    {page !== 'reports' && <div className="actions">
      {offset > 0 && <button onClick={() => setOffset(offset-100)}>Previous</button>}
      {rows?.length === 100 && <button onClick={() => setOffset(offset+100)}>Next</button>}</div>}
  </>;
}
function ListingForm({category,item,onDone,onCancel}) {
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  async function save(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const file = values.get('poster');
    setBusy(true); setMessage('');
    try {
      let imageUrl = String(values.get('imageUrl')).trim();
      if (file.size) {
        if (file.size > 2*1024*1024) throw new Error('Choose a poster under 2 MB');
        const response = await fetch('/api/admin/posters',{method:'POST',headers:{'Content-Type':file.type},body:file});
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        imageUrl = result.url;
      }
      const body = {title:values.get('title'),description:values.get('description'),imageUrl};
      if (item) body.archived = values.has('archived');
      await api('/admin/'+category+(item ? '/'+item.id : ''),{method:item ? 'PATCH' : 'POST',body});
      form.reset();
      setMessage('Listing saved.');
      onDone();
    } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }
  return <form className="panel operation" onSubmit={save}>
    <h2>{item ? 'Edit '+item.title : 'Create '+({movies:'movie',events:'event',concerts:'concert'})[category]}</h2>
    <div className="form-grid">
      <label>Title<input name="title" defaultValue={item?.title} required maxLength="180"/></label>
      <label>Description<textarea name="description" defaultValue={item?.description} required maxLength="10000"/></label>
      <label>Upload poster<input name="poster" type="file" accept="image/jpeg,image/png,image/webp"/></label>
      <label>Poster URL<input name="imageUrl" defaultValue={item?.image_url} placeholder="https://…"/></label>
    </div>
    {item?.image_url && <img className="poster-preview" src={item.image_url} alt="Current listing poster"/>}
    {item && <label className="actions"><input name="archived" type="checkbox" defaultChecked={!!item.archived}/>Archived</label>}
    <div className="actions"><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save listing'}</button>
      {item && <button type="button" onClick={onCancel} disabled={busy}>Cancel</button>}
      {message && <p role="status">{message}</p>}</div>
  </form>;
}
function localInput(value) {
  if (!value) return '';
  const date = new Date(utc(value));
  return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
function ShowForm({item,onDone,onCancel}) {
  const options = useRequest(item ? null : '/admin/show-options');
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  return <form className="panel operation" onSubmit={async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true); setMessage('');
    try {
      const body = {
        startsAt:new Date(data.get('startsAt')).toISOString(),endsAt:new Date(data.get('endsAt')).toISOString(),
        price:Math.round(Number(data.get('price'))*100)
      };
      const count = data.get('seatCount');
      if (count && (!item || Number(count) !== Number(item.seat_count))) body.seatCount = Number(count);
      if (!item) {
        body.listingId = Number(data.get('listingId'));
        body.hallId = Number(data.get('hallId'));
      }
      await api('/admin/schedules'+(item ? '/'+item.id : ''),{method:item ? 'PATCH' : 'POST',body});
      form.reset(); setMessage('Show saved.'); onDone();
    } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }}>
    <h2>{item ? 'Edit show · '+item.title : 'Create show'}</h2>
    <Status request={options}/>
    {item && <p>{item.hall}</p>}
    <div className="form-grid">
      {!item && <>
        <label>Listing<select name="listingId" required defaultValue=""><option value="">Choose a listing</option>
          {options.data?.listings.map(row => <option key={row.id} value={row.id}>{row.title} · {row.category}</option>)}</select></label>
        <label>Hall<select name="hallId" required defaultValue=""><option value="">Choose a hall</option>
          {options.data?.halls.map(row => <option key={row.id} value={row.id} disabled={!Number(row.capacity)}>
            {row.venue} · {row.name} ({row.capacity} seats)</option>)}</select></label>
      </>}
      <label>Start time<input name="startsAt" type="datetime-local" defaultValue={localInput(item?.starts_at)} required/></label>
      <label>End time<input name="endsAt" type="datetime-local" defaultValue={localInput(item?.ends_at)} required/></label>
      <label>Ticket price (₹)<input name="price" type="number" min="0.01" max="10000" step="0.01"
        defaultValue={item ? item.base_price/100 : ''} required/></label>
      <label>Seats on sale<input name="seatCount" type="number" min="1" max="10000"
        defaultValue={item?.seat_count ?? ''} placeholder="All hall seats"/></label>
    </div>
    <div className="actions"><button className="primary" disabled={busy || (!item && !options.data)}>{busy ? 'Saving…' : 'Save show'}</button>
      {item && <button type="button" onClick={onCancel} disabled={busy}>Cancel</button>}
      {message && <p role="status">{message}</p>}</div>
  </form>;
}
function Dashboard({request}) {
  const reports = useRequest('/admin/reports');
  const recent = useRequest('/admin/bookings');
  const data = request.data;
  return <><Status request={request}/>
    {data && <div className="stats">{[['bookings','Confirmed bookings'],['revenue','Ticket revenue'],['schedules','Upcoming shows'],['customers','Customers'],['active_holds','Active holds']]
      .map(([key,label]) => <div className="panel" key={key}><span>{label}</span><strong>{key === 'revenue' ? money(data[key]) : data[key]}</strong></div>)}</div>}
    <h2>Bookings over the last 30 days</h2><Status request={reports} empty="No activity yet."/>
    {reports.data?.length > 0 && <div className="panel chart">{reports.data.slice(0,10).reverse().map(row => <div key={row.date}>
      <span>{row.date.slice(0,10)}</span><meter min="0" max={Math.max(...reports.data.map(d => d.bookings))} value={row.bookings}/>
      <b>{row.bookings}</b></div>)}</div>}
    <h2>Recent bookings</h2><Status request={recent} empty="No bookings yet."/>
    {recent.data?.length > 0 && <Table rows={recent.data.slice(0,10)}/>}</>;
}
function Reports({request}) {
  const occupancy = useRequest('/admin/reports/occupancy');
  return <>
    <h2>Revenue by day</h2><Status request={request} empty="No revenue to display."/>
    {request.data?.length > 0 && <Table rows={request.data}/>}
    <h2>Seat occupancy by show</h2><Status request={occupancy} empty="No schedules to display."/>
    {occupancy.data?.length > 0 && <Table rows={occupancy.data}/>}
  </>;
}
function display(key,value) {
  if (value === null || value === '') return '—';
  if (['balance','balance_after','amount','price','total','revenue','base_price'].includes(key)) return money(value);
  if (['archived','active'].includes(key)) return value ? 'Yes' : 'No';
  if (key.endsWith('_at')) return when(value);
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}
function Table({rows,render}) {
  const columns = Object.keys(rows[0]).filter(key => !['ticket_token','image_url','description'].includes(key));
  return <div className="table-wrap"><table><thead><tr>{columns.map(key => <th key={key}>{formatLabel(key)}</th>)}
    {render && <th>Actions</th>}</tr></thead><tbody>{rows.map((row,i) => <tr key={row.id ?? i}>
      {columns.map(key => <td key={key}>{display(key,row[key])}</td>)}
      {render && <td>{render(row)}</td>}</tr>)}</tbody></table></div>;
}
function Operation({title,fields,path,method = 'POST',onDone}) {
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  return <form className="panel operation" onSubmit={async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const data = Object.fromEntries(fields.map(([key,,type]) => {
      const value = values.get(key);
      return [key,type === 'number' ? Number(value) : type === 'datetime-local' ? new Date(value).toISOString() :
        type === 'checkbox' ? values.has(key) : value];
    }));
    setBusy(true); setMessage('');
    try {
      const result = await api(typeof path === 'function' ? path(data) : path,{method,body:data});
      setMessage(result.id ? 'Saved. Record ID '+result.id : 'Saved.');
      if (method === 'POST') form.reset();
      onDone();
    } catch (e) { setMessage(e.message); } finally { setBusy(false); }
  }}><h2>{title}</h2><div className="form-grid">{fields.map(([key,label,type = 'text',value = '',required = true]) =>
    <label key={key}>{label}{type === 'textarea' ? <textarea name={key} defaultValue={value} required={required}/> :
      type === 'checkbox' ? <input name={key} type="checkbox" defaultChecked={value}/> :
      <input name={key} type={type} defaultValue={value} required={required}/>}</label>)}</div>
    <div className="actions"><button className="primary" disabled={busy}>Save</button>{message && <p role="status">{message}</p>}</div></form>;
}
function RecordAction({label,path,body,onDone}) {
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  return <><button disabled={busy} onClick={async () => {
    setBusy(true); setError('');
    try { await api(path,{method:'PATCH',body}); onDone(); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  }}>{label}</button>{error && <p role="alert" className="error">{error}</p>}</>;
}
function TicketCheck() {
  const [result,show] = useState(null);
  const [error,fail] = useState('');
  return <form className="panel stack narrow" onSubmit={async event => {
    event.preventDefault(); fail(''); show(null);
    try { show(await api('/admin/tickets/validate',{method:'POST',body:{token:new FormData(event.currentTarget).get('token')}})); }
    catch (e) { fail(e.message); }
  }}><label>Ticket token<input name="token" required/></label><button className="primary">Validate ticket</button>
    {error && <p className="error" role="alert">{error}</p>}
    {result && <p role="status">{result.cancelled_at ? 'Cancelled' : 'Valid'} · {result.title} · {when(result.starts_at)}</p>}
  </form>;
}
createRoot(document.getElementById('root')).render(<App/>);
