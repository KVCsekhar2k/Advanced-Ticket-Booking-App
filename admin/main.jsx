import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {FiActivity,FiCalendar,FiCreditCard,FiGrid,FiLogOut,FiMapPin,FiSettings,FiUsers} from 'react-icons/fi';
import {api,money,useRequest,when} from '../shared/client.js';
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
  const mutation = listing ? [
    ['title','Title'],['description','Description','textarea'],['imageUrl','Poster URL','url','',false]
  ] : ({
    venues:[['name','Venue name'],['city','City'],['address','Address']],
    halls:[['name','Hall name'],['venueId','Venue ID','number']],
    schedules:[['listingId','Listing ID','number'],['hallId','Hall ID','number'],['startsAt','Start time','datetime-local'],['price','Price in paise','number']]
  })[page];
  return <>
    {mutation && <Operation title={'Create '+({movies:'movie',events:'event',concerts:'concert',venues:'venue',halls:'hall',schedules:'schedule'})[page]}
      fields={mutation} path={'/admin/'+page} onDone={reload}/>}
    {page === 'halls' && <Operation title="Add a row of seats" fields={[
      ['hallId','Hall ID','number'],['row','Row label'],['first','First seat number','number',1],['count','Number of seats','number']
    ]} path={data => '/admin/halls/'+data.hallId+'/seats'} onDone={reload}/>}
    {listing && editing && <Operation key={editing.id} title={'Edit '+editing.title} fields={[
      ['title','Title','text',editing.title],['description','Description','textarea',editing.description],
      ['imageUrl','Poster URL','url',editing.image_url,false],['archived','Archived','checkbox',!!editing.archived]
    ]} path={'/admin/'+page+'/'+editing.id} method="PATCH" onDone={() => { edit(null); reload(); }}/>}
    <Status request={request} empty="No records to display."/>
    {rows?.length > 0 && <Table rows={rows} render={listing ? row => <button onClick={() => edit(row)}>Edit</button> :
      page === 'users' ? row => row.role === 'customer' && <RecordAction
        label={row.active ? 'Disable' : 'Enable'} path={'/admin/users/'+row.id+'/status'} body={{active:!row.active}} onDone={reload}/> : null}/>}
    {page !== 'reports' && <div className="actions">
      {offset > 0 && <button onClick={() => setOffset(offset-100)}>Previous</button>}
      {rows?.length === 100 && <button onClick={() => setOffset(offset+100)}>Next</button>}</div>}
  </>;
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
  if (['balance','balance_after','amount','price','total','revenue'].includes(key)) return money(value);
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
