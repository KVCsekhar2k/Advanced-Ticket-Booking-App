import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {FiArrowRight,FiCalendar,FiFilm,FiMapPin,FiMusic,FiSearch,FiUser,FiCreditCard,FiHome} from 'react-icons/fi';
import {io} from 'socket.io-client';
import {api,money,useRequest,utc,when} from '../shared/client.js';
import {AccountForm,Status} from '../shared/ui.jsx';
import '../shared/style.css';
import './hero.css';
import './mobile.css';

const types = {movies:'Telugu Movies',events:'Events',concerts:'Concerts'};
const icons = {movies:FiFilm,events:FiCalendar,concerts:FiMusic};
const photos = {
  movies:'/images/movies.jpg',
  events:'/images/events.jpg',
  concerts:'/images/concerts.jpg'
};
function useRoute() {
  const [path,set] = useState(location.hash.slice(1) || '/');
  useEffect(() => {
    const change = () => set(location.hash.slice(1) || '/');
    addEventListener('hashchange',change);
    return () => removeEventListener('hashchange',change);
  },[]);
  return path;
}
const go = path => { location.hash = path; };
function App() {
  const path = useRoute();
  const [version,refresh] = useState(0);
  const session = useRequest('/users/profile',version);
  const user = session.data;
  const [category,id,extra] = path.split('/').slice(1);
  const [city,setCity] = useState('');
  const cities = useRequest('/cities');
  const signedIn = () => { refresh(n => n+1); go('/'); };
  const [notice,setNotice] = useState('');
  useEffect(() => { setNotice(''); },[path]);
  return <>
    <header><div className="shell bar">
      <a className="brand" href="#/">seatbooking<span>.</span></a>
      <label className="location"><FiMapPin/><select aria-label="City" value={city} onChange={e => setCity(e.target.value)}>
        <option value="">All cities</option>{cities.data?.map(row => <option key={row.city}>{row.city}</option>)}
      </select></label>
      <nav aria-label="Account">
        {user ? <><a href="#/bookings">My tickets</a><a href="#/wallet"><FiCreditCard/> Wallet</a><a href="#/profile"><FiUser/> Account</a></> :
          <a href="#/login" className="primary">Sign in</a>}
      </nav>
    </div></header>
    <main className="shell">
      {notice && <p role="alert" className="error">{notice}</p>}
      {!category && <Explore city={city}/>}
      {category === 'browse' && <Explore city={city} browse/>}
      {Object.hasOwn(types,category) && <Listing category={category} id={id} city={city} user={user}/>}
      {(category === 'login' || category === 'register') && <div className="account">
        <AccountForm register={category === 'register'} key={category} onDone={signedIn}/>
        <a href={category === 'register' ? '#/login' : '#/register'}>{category === 'register' ? 'Already registered? Sign in' : 'New here? Create an account'}</a>
      </div>}
      {['wallet','bookings','profile','checkout'].includes(category) && (session.loading ? <p>Loading…</p> :
        !user ? <p>Please <a href="#/login">sign in</a> to continue.</p> :
          category === 'wallet' ? <Wallet key={user.id}/> :
          category === 'bookings' ? <Bookings id={id} ticket={extra === 'ticket'}/> :
          category === 'checkout' ? <Hold id={id}/> :
          <Profile user={user} refresh={() => refresh(n => n+1)} logout={async () => {
            try { await api('/auth/logout',{method:'POST'}); signedIn(); } catch (error) { setNotice(error.message); }
          }}/>)}
    </main>
    <MobileNav category={category} user={user}/>
    <footer className="shell"><a className="brand" href="#/">seatbooking<span>.</span></a><span>Movies, events and concerts</span></footer>
  </>;
}
function MobileNav({category,user}) {
  const links = [
    ['','/','Home',FiHome],
    ['browse','/browse','Explore',FiSearch],
    ['bookings','/bookings','Tickets',FiCalendar],
    ['wallet','/wallet','Wallet',FiCreditCard],
    [user ? 'profile' : 'login',user ? '/profile' : '/login','Account',FiUser]
  ];
  return <nav className="mobile-nav" aria-label="Main navigation">
    {links.map(([key,path,label,Icon]) => {
      const active = key === 'browse' ? category === key || Object.hasOwn(types,category) :
        key === 'bookings' ? category === key || category === 'checkout' : (category ?? '') === key;
      return <a key={label} href={'#'+path} aria-current={active ? 'page' : undefined}><Icon aria-hidden="true"/><span>{label}</span></a>;
    })}
  </nav>;
}
function Explore({category,city,browse = false}) {
  const [search,setSearch] = useState('');
  const [term,setTerm] = useState('');
  const [before,setBefore] = useState('');
  useEffect(() => setBefore(''),[category,city,term]);
  const query = new URLSearchParams({search:term,city,...(before ? {before} : {})});
  const results = useRequest('/'+(category ?? 'search')+'?'+query);
  return <>
    {!category && !browse && <section className="hero">
      <div className="hero-inner"><p className="eyebrow">Movies · Events · Concerts</p>
        <h1>Your next experience awaits.</h1>
        <p>Discover Telugu cinema, exciting events and unforgettable live concerts.</p>
        <a href="#/movies" className="primary">Browse Telugu movies <FiArrowRight/></a>
      </div>
    </section>}
    <section className="section" id="explore">
      <div className="split"><h2>{types[category] ?? 'Explore live experiences'}</h2>
        <form className="search" role="search" onSubmit={e => { e.preventDefault(); setTerm(search.trim()); }}>
          <input aria-label="Search listings" value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Search movies, events and concerts"/><button aria-label="Search"><FiSearch/></button>
        </form>
      </div>
      <nav className="tabs" aria-label="Categories"><a className={!category ? 'current' : ''} href="#/">All</a>
        {Object.entries(types).map(([key,label]) => <a className={key === category ? 'current' : ''} href={'#/'+key} key={key}>{label}</a>)}</nav>
      <Status request={results} empty="No listings match your search."/>
      <div className="cards">{results.data?.map(item => <Card key={item.id} item={item}/>)}</div>
      <div className="actions">{before && <button onClick={() => setBefore('')}>First page</button>}
        {results.data?.length === 40 && <button onClick={() => setBefore(results.data.at(-1).id)}>Next page</button>}</div>
    </section>
  </>;
}
function Card({item}) {
  const Icon = icons[item.category];
  return <a className="card" href={'#/'+item.category+'/'+item.id}>
    <img src={item.image_url || photos[item.category]} alt="" loading="lazy"/>
    <div><p className="eyebrow"><Icon/> {types[item.category]}</p><h3>{item.title}</h3><span>View showtimes <FiArrowRight/></span></div>
  </a>;
}
function Listing({category,id,city,user}) {
  const item = useRequest(id && '/'+category+'/'+id);
  const schedules = useRequest(id && '/listings/'+id+'/schedules');
  const [show,setShow] = useState(null);
  useEffect(() => setShow(null),[id]);
  if (!id) return <Explore category={category} city={city}/>;
  if (!item.data) return <Status request={item}/>;
  const listing = item.data;
  return <div className="section">
    <a href={'#/'+category}>‹ {types[category]}</a>
    <div className="detail"><img src={listing.image_url || photos[category]} alt=""/>
      <div><p className="eyebrow">{types[category]}</p><h1>{listing.title}</h1><p>{listing.description}</p></div></div>
    <h2>Showtimes</h2>
    <Status request={schedules} empty="No upcoming showtimes."/>
    <div className="actions">{schedules.data?.map(s => <button key={s.id} aria-pressed={show === s.id}
      onClick={() => setShow(s.id)}>{when(s.starts_at)} · {s.venue}, {s.city} · {money(s.base_price)}</button>)}</div>
    {show && <SeatMap key={show} show={show} user={user}/>}
  </div>;
}
function SeatMap({show,user}) {
  const [version,refresh] = useState(0);
  const [selected,select] = useState([]);
  const [count,setCount] = useState(2);
  const [error,fail] = useState('');
  const [busy,setBusy] = useState(false);
  const request = useRequest('/schedules/'+show+'/seats',version);
  const seats = request.data ?? [];
  useEffect(() => {
    const socket = io({transports:['websocket']});
    const reload = () => refresh(v => v+1);
    socket.on('connect',() => { socket.emit('schedule:join',show); reload(); });
    for (const name of ['seats:locked','seats:released','seats:booked','seats:changed']) socket.on(name,reload);
    const poll = setInterval(reload,15000);
    return () => { clearInterval(poll); socket.disconnect(); };
  },[show]);
  const rows = Object.groupBy(seats,seat => seat.row_label);
  const available = selected.filter(id => seats.some(s => s.id === id && s.status === 'available'));
  const total = seats.filter(s => available.includes(s.id)).reduce((sum,s) => sum+s.price,0);
  async function action(callback) {
    setBusy(true); fail('');
    try { await callback(); } catch (e) { fail(e.message); refresh(v => v+1); } finally { setBusy(false); }
  }
  return <section className="panel seat-map">
    <div className="split"><h2>Select your seats</h2><div className="actions">
      <label>Seats together<select value={count} onChange={event => setCount(Number(event.target.value))}>
        {Array.from({length:8},(_,i) => <option key={i+1}>{i+1}</option>)}</select></label>
      <button disabled={busy} onClick={() => action(async () => {
        const result = await api('/schedules/'+show+'/adjacent?count='+count);
        if (!result.length) throw new Error('No adjacent seats are available for this group.');
        select(result.map(seat => seat.id));
      })}>Find seats together</button>
    </div></div>
    <Status request={request} empty="No seats are configured."/>
    <div className="screen">Screen / Stage</div>
    <div className="rows">{Object.entries(rows).map(([row,items]) => <div className="seat-row" key={row}><b>{row}</b>
      {items.map(s => <button key={s.id} className={'seat '+s.status+(available.includes(s.id) ? ' chosen' : '')}
        aria-label={row+s.seat_number+' '+s.status+' '+money(s.price)} aria-pressed={available.includes(s.id)}
        disabled={s.status !== 'available'}
        onClick={() => select(available.includes(s.id) ? available.filter(x => x !== s.id) : available.length < 8 ? [...available,s.id] : available)}>
        {s.seat_number}</button>)}</div>)}</div>
    <div className="legend"><span>Available</span><span className="chosen">Selected</span><span className="locked">Held</span><span className="booked">Booked</span></div>
    {error && <p role="alert" className="error">{error}</p>}
    <div className="split"><strong>{available.length} selected · {money(total)}</strong>
      <button className="primary" disabled={busy || !available.length} onClick={() => {
        if (!user) return go('/login');
        action(async () => {
          const hold = await api('/reservations',{method:'POST',body:{scheduleId:show,seatIds:available}});
          go('/checkout/'+hold.id);
        });
      }}>{user ? 'Hold seats' : 'Sign in to hold seats'}</button></div>
  </section>;
}
function Hold({id}) {
  const request = useRequest('/reservations/'+id);
  const wallet = useRequest('/wallet');
  const [time,setTime] = useState(Date.now());
  const [error,fail] = useState('');
  const [busy,setBusy] = useState(false);
  useEffect(() => {
    const timer = setInterval(() => setTime(Date.now()),250);
    return () => clearInterval(timer);
  },[]);
  if (!request.data) return <Status request={request}/>;
  const row = request.data;
  const seconds = Math.max(0,Math.ceil((utc(row.expires_at)-time)/1000));
  const active = row.status === 'active' && seconds > 0;
  async function action(fn) {
    setBusy(true); fail('');
    try { await fn(); } catch (e) { fail(e.message); } finally { setBusy(false); }
  }
  return <section className="panel narrow stack section"><h1>Complete your booking</h1>
    <div className="timer" aria-label="Time remaining">{String(Math.floor(seconds/60)).padStart(2,'0')}:{String(seconds%60).padStart(2,'0')}</div>
    <p>{active ? 'Your seats are held while you check out.' : 'This seat hold is closed.'}</p>
    {row.seats.length > 0 && <p>Seats {row.seats.map(seat => seat.row_label+seat.seat_number).join(', ')}</p>}
    <div className="split"><span>Total</span><strong>{money(row.total)}</strong></div>
    {wallet.data && <p>Wallet balance {money(wallet.data.balance)}</p>}
    <small>Demo checkout uses simulated payments.</small>
    {error && <p role="alert" className="error">{error}</p>}
    <button className="primary" disabled={!active || busy} onClick={() => action(async () => {
      const booking = await api('/bookings/wallet-payment',{method:'POST',body:{reservationId:id}}); go('/bookings/'+booking.id);
    })}>Pay from wallet</button>
    <button disabled={!active || busy} onClick={() => action(async () => {
      const booked = await api('/bookings/demo-payment',{method:'POST',body:{reservationId:id}});
      go('/bookings/'+booked.id);
    })}>Simulate payment</button>
    <button disabled={!active || busy} onClick={() => action(async () => {
      await api('/reservations/'+id,{method:'DELETE'}); go('/');
    })}>Release seats</button>
  </section>;
}
function Wallet() {
  const [version,refresh] = useState(0);
  const [offset,page] = useState(0);
  const [error,fail] = useState('');
  const [busy,setBusy] = useState(false);
  const pending = useRef(null);
  const wallet = useRequest('/wallet',version);
  const ledger = useRequest('/wallet/transactions?offset='+offset,version);
  useEffect(() => {
    const socket = io({transports:['websocket']});
    socket.on('wallet:updated',() => refresh(n => n+1));
    return () => socket.disconnect();
  },[]);
  return <section className="section"><h1>My wallet</h1>
    <div className="wallet panel"><Status request={wallet}/><p>Available balance</p><h2>{wallet.data && money(wallet.data.balance)}</h2>
      <form className="actions" onSubmit={async event => {
        event.preventDefault();
        const amount = Math.round(Number(new FormData(event.currentTarget).get('amount'))*100);
        setBusy(true); fail('');
        if (pending.current?.amount !== amount) pending.current = {amount,requestId:crypto.randomUUID()};
        try {
          await api('/wallet/topups',{method:'POST',body:pending.current});
          pending.current = null;
          page(0); refresh(n => n+1);
        }
        catch (e) { fail(e.message); } finally { setBusy(false); }
      }}><label>Amount in rupees<input name="amount" type="number" min="1" max="10000" step="0.01" required/></label>
        <button className="primary" disabled={busy}>Add demo money</button></form>
      <small>Demo funds are for testing bookings.</small>
      {error && <p role="alert" className="error">{error}</p>}
    </div>
    <h2>Recent transactions</h2><Status request={ledger} empty="Your wallet activity will appear here."/>
    {ledger.data?.map(t => <div className="split list-row" key={t.id}>
      <span>{t.kind.replaceAll('_',' ')} <small>{when(t.created_at)}</small></span><strong>{money(t.amount)}</strong></div>)}
    <Paging offset={offset} page={page} count={ledger.data?.length}/>
  </section>;
}
function Paging({offset,page,count}) {
  return <div className="actions">{offset > 0 && <button onClick={() => page(offset-100)}>Previous</button>}
    {count === 100 && <button onClick={() => page(offset+100)}>Next</button>}</div>;
}
function Bookings({id,ticket}) {
  const [version,refresh] = useState(0);
  const [offset,page] = useState(0);
  const [busy,setBusy] = useState(false);
  const [error,fail] = useState('');
  const request = useRequest(id ? '/bookings/'+id+(ticket ? '/ticket' : '') : '/bookings?offset='+offset,version);
  const data = request.data;
  if (!id) return <section className="section"><h1>My tickets</h1>
    <Status request={request} empty="Your bookings will appear here."/>
    {data?.map(row => <a className="split list-row" href={'#/bookings/'+row.id} key={row.id}>
      <span>{row.title}<small>{when(row.starts_at)}</small></span><strong>{row.cancelled_at ? 'Cancelled' : utc(row.starts_at) < Date.now() ? 'Completed' : 'Upcoming'}</strong></a>)}
    <Paging offset={offset} page={page} count={data?.length}/></section>;
  return <section className="section"><a href="#/bookings">‹ My tickets</a><Status request={request}/>
    {data && <div className="panel stack narrow"><h1>{data.title}</h1><p>{data.venue} · {when(data.starts_at)}</p>
      <p>Seats {data.seats.map(s => s.row_label+s.seat_number).join(', ')}</p>
      {ticket ? <><img className="qr" src={data.qr} alt="Ticket QR code"/><small>Ticket code {data.token}</small><button onClick={() => print()}>Print ticket</button></> :
        <><strong>{data.cancelled_at ? 'Cancelled' : money(data.total)}</strong>
          {!data.cancelled_at && <><a className="primary" href={'#/bookings/'+id+'/ticket'}>Open ticket</a>
            <button disabled={busy} onClick={async () => {
              if (!confirm('Cancel this booking and credit the amount to your wallet?')) return;
              setBusy(true); fail('');
              try { await api('/bookings/'+id+'/cancel',{method:'POST'}); refresh(n => n+1); }
              catch (e) { fail(e.message); } finally { setBusy(false); }
            }}>Cancel booking</button></>}</>}
      {error && <p role="alert" className="error">{error}</p>}</div>}
  </section>;
}
function Profile({user,refresh,logout}) {
  const [message,set] = useState('');
  return <div className="section"><form className="panel stack narrow" onSubmit={async event => {
    event.preventDefault();
    try {
      await api('/users/profile',{method:'PATCH',body:{name:new FormData(event.currentTarget).get('name')}});
      set('Profile updated'); refresh();
    } catch (e) { set(e.message); }
  }}><h1>My account</h1><p>{user.email}</p><label>Name<input name="name" defaultValue={user.name} maxLength="100" required/></label>
    {message && <p role="status">{message}</p>}<button className="primary">Save profile</button><button type="button" onClick={logout}>Sign out</button>
  </form><Activity/></div>;
}
function Activity() {
  const [version,refresh] = useState(0);
  const request = useRequest('/users/notifications',version);
  useEffect(() => {
    const socket = io({transports:['websocket']});
    const update = () => refresh(n => n+1);
    socket.on('connect',update);
    socket.on('notification:new',update);
    return () => socket.disconnect();
  },[]);
  return <section><h2>Notifications</h2><Status request={request} empty="No notifications yet."/>
    {request.data?.map(item => <div className="split list-row" key={item.id}>
      <span><strong>{item.title}</strong><small>{item.detail}</small></span><small>{when(item.created_at)}</small>
    </div>)}
  </section>;
}
createRoot(document.getElementById('root')).render(<App/>);
