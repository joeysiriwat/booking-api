import React, { useState, useEffect, useRef, useCallback } from "react";

// ─── Config ───────────────────────────────────────────────────────────────────
const API = import.meta.env.VITE_API_URL || "http://localhost:8000";

// ─── Constants ────────────────────────────────────────────────────────────────
const SW=155, CW=44, RH=44, HDR=48, SK=14, BAR_H=32, BAR_T=6;
const EPOCH = new Date(2017,0,1); EPOCH.setHours(0,0,0,0);
const END   = new Date(2032,0,1); END.setHours(0,0,0,0);
const TOTAL_DAYS = Math.ceil((END-EPOCH)/86400000);
const TOTAL_W    = SW + TOTAL_DAYS * CW;
const BUFFER     = 60; // extra days to render off-screen

const STATUS = {
  confirmed:  { bg:"#2E9A2E", label:"Fully paid"    },
  pending:    { bg:"#FFD000", label:"Down payment"   },
  checkedout: { bg:"#F2A0A0", label:"Checked out"    },
  cancelled:  { bg:"#9b59b6", label:"Cancelled"      },
};
const MONTH_SHORT = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const DAY_SHORT   = ["SU","MO","TU","WE","TH","FR","SA"];

const today = new Date(); today.setHours(0,0,0,0);

// ─── Helpers ──────────────────────────────────────────────────────────────────
function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
function pd(s)    { const d=new Date(s); d.setHours(0,0,0,0); return d; }
function addDays(d,n){ const r=new Date(d); r.setDate(r.getDate()+n); return r; }
function diffDays(a,b){ return Math.round((pd(b)-pd(a))/86400000); }
function di(dateStr)  { return Math.round((pd(dateStr)-EPOCH)/86400000); } // day index from EPOCH
function dateFromDI(i){ return addDays(EPOCH,i); }

// ─── App ─────────────────────────────────────────────────────────────────────
export default function App() {
  const [rooms,    setRooms]    = useState([]);
  const [bookings, setBookings] = useState([]);
  const [month,    setMonth]    = useState(today.getMonth());
  const [year,     setYear]     = useState(today.getFullYear());
  const [scrollL,  setScrollL]  = useState(0);
  const [selected, setSelected] = useState(null);
  const [modalTab, setModalTab] = useState("booking");
  const [addModal, setAddModal] = useState(false);
  const [form,     setForm]     = useState({});
  const [view,     setView]     = useState("calendar");
  const [saving,   setSaving]   = useState(false);

  const calRef       = useRef(null);
  const fetchedMths  = useRef(new Set());
  const fromNav      = useRef(false);  // true = nav caused month change, not scroll

  const todayStr = ymd(today);

  // ─── Fetch Rooms ──────────────────────────────────────────────────────────
  useEffect(() => {
    fetch(`${API}/api/rooms`).then(r=>r.json()).then(setRooms).catch(console.error);
  }, []);

  // ─── Fetch Bookings (lazy per month) ──────────────────────────────────────
  const fetchMonth = useCallback((y, m) => {
    const key = `${y}-${String(m+1).padStart(2,"0")}`;
    if (fetchedMths.current.has(key)) return;
    fetchedMths.current.add(key);
    fetch(`${API}/api/bookings?month=${key}`)
      .then(r => r.json())
      .then(data => {
        const norm = data.map(b => ({
          id:        b.id,
          roomId:    b.room_id,
          guestName: b.guest?.name || "Unknown",
          phone:     b.guest?.phone || "",
          checkIn:   b.check_in,
          checkOut:  b.check_out,
          guests:    b.num_guests,
          total:     b.total_amount,
          status:    b.status === "checked_in" ? "confirmed" : b.status,
        }));
        setBookings(prev => {
          const seen = new Set(prev.map(b=>b.id));
          return [...prev, ...norm.filter(b=>!seen.has(b.id))];
        });
      })
      .catch(()=>{ fetchedMths.current.delete(key); }); // retry on error
  }, []);

  // Initial fetch: today ±2 months
  useEffect(() => {
    for (let i=-2; i<=2; i++) {
      let m=today.getMonth()+i, y=today.getFullYear();
      while(m<0){m+=12;y--;} while(m>11){m-=12;y++;}
      fetchMonth(y,m);
    }
  }, []);

  // Scroll to today on mount
  useEffect(() => {
    if (!calRef.current) return;
    const todayDI = di(todayStr);
    calRef.current.scrollLeft = Math.max(0, todayDI*CW - (window.innerWidth-SW)/2);
  }, []);

  // Jump to month when nav button / month tab clicked
  useEffect(() => {
    if (!fromNav.current || !calRef.current) return;
    fromNav.current = false;
    const targetDate = new Date(year, month, 1);
    calRef.current.scrollLeft = Math.max(0, di(ymd(targetDate))*CW - 60);
  }, [year, month]);

  const sidebarRef = useRef(null);

  // ─── Scroll handler ───────────────────────────────────────────────────────
  function onScroll(e) {
    const sl = e.currentTarget.scrollLeft;
    const st = e.currentTarget.scrollTop;
    setScrollL(sl);

    // sync sidebar vertical scroll
    if (sidebarRef.current) sidebarRef.current.scrollTop = st;

    // Update month label
    const vw = window.innerWidth - SW;
    const centerDI = Math.floor((sl + vw/2) / CW);
    const centerDate = dateFromDI(Math.max(0, centerDI));
    const newM = centerDate.getMonth(), newY = centerDate.getFullYear();
    if (newM !== month || newY !== year) { setMonth(newM); setYear(newY); }

    // Lazy-fetch visible months + buffer
    const firstD = dateFromDI(Math.max(0, Math.floor(sl/CW) - BUFFER));
    const lastD  = dateFromDI(Math.min(TOTAL_DAYS-1, Math.ceil((sl+vw)/CW) + BUFFER));
    let d = new Date(firstD.getFullYear(), firstD.getMonth(), 1);
    while (d <= lastD) {
      fetchMonth(d.getFullYear(), d.getMonth());
      d = new Date(d.getFullYear(), d.getMonth()+1, 1);
    }
  }

  // ─── Navigation ───────────────────────────────────────────────────────────
  function prevMonth() {
    fromNav.current = true;
    if(month===0){setYear(y=>y-1);setMonth(11);}else setMonth(m=>m-1);
  }
  function nextMonth() {
    fromNav.current = true;
    if(month===11){setYear(y=>y+1);setMonth(0);}else setMonth(m=>m+1);
  }
  function goToday() {
    fromNav.current = true;
    setYear(today.getFullYear()); setMonth(today.getMonth());
    if (calRef.current) {
      calRef.current.scrollLeft = Math.max(0, di(todayStr)*CW - (window.innerWidth-SW)/2);
    }
  }
  function jumpToMonth(m) {
    fromNav.current = true;
    setMonth(m);
    fetchMonth(year, m);
  }

  // ─── Click on grid ────────────────────────────────────────────────────────
  function onGridClick(e) {
    if (!calRef.current) return;
    const rect = calRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left + calRef.current.scrollLeft;
    const y2 = e.clientY - rect.top  + calRef.current.scrollTop;
    if (x < SW || y2 < HDR) return;

    const dayI   = Math.floor((x-SW)/CW);
    const roomI  = Math.floor((y2-HDR)/RH);
    if (roomI < 0 || roomI >= rooms.length) return;

    const d    = dateFromDI(dayI);
    const room = rooms[roomI];
    const ds   = ymd(d);

    const bk = bookings.find(b=>b.roomId===room.id && ds>=b.checkIn && ds<b.checkOut)
            || bookings.find(b=>b.roomId===room.id && ds===b.checkOut);
    if (bk) { setSelected(bk); setModalTab("booking"); }
    else {
      setForm({roomId:room.id, checkIn:ds, checkOut:ymd(addDays(d,1)), guestName:"", phone:"", guests:1, status:"confirmed"});
      setAddModal(true);
    }
  }

  // ─── Save / Delete / UpdateStatus ────────────────────────────────────────
  async function saveBooking() {
    if (!form.guestName||!form.checkIn||!form.checkOut) return;
    setSaving(true);
    try {
      const res = await fetch(`${API}/api/bookings`, {
        method:"POST",
        headers:{"Content-Type":"application/json","Accept":"application/json"},
        body:JSON.stringify({
          room_id:parseInt(form.roomId), check_in:form.checkIn, check_out:form.checkOut,
          num_guests:parseInt(form.guests)||1,
          guest:{name:form.guestName, phone:form.phone},
        }),
      });
      if (res.ok) {
        const b = await res.json();
        const norm = {
          id:b.id, roomId:b.room_id,
          guestName:b.guest?.name||form.guestName, phone:b.guest?.phone||form.phone,
          checkIn:b.check_in, checkOut:b.check_out,
          guests:b.num_guests, total:b.total_amount, status:b.status,
        };
        setBookings(p=>[...p,norm]);
        setAddModal(false);
      } else { const e=await res.json(); alert(e.message||"Error"); }
    } catch(e){ alert("Connection error"); }
    finally { setSaving(false); }
  }

  async function deleteBooking(id) {
    await fetch(`${API}/api/bookings/${id}`,{method:"DELETE"});
    setBookings(p=>p.filter(b=>b.id!==id));
    setSelected(null);
  }

  async function updateStatus(id,status) {
    await fetch(`${API}/api/bookings/${id}/status`,{
      method:"PATCH",
      headers:{"Content-Type":"application/json","Accept":"application/json"},
      body:JSON.stringify({status}),
    });
    setBookings(p=>p.map(b=>b.id===id?{...b,status}:b));
    setSelected(p=>p?{...p,status}:p);
  }

  async function saveSelected() {
    if (!selected) return;
    try {
      await fetch(`${API}/api/bookings/${selected.id}/status`,{
        method:"PATCH",
        headers:{"Content-Type":"application/json","Accept":"application/json"},
        body:JSON.stringify({status: selected.status}),
      });
      setBookings(p=>p.map(b=>b.id===selected.id?{...b,...selected}:b));
      setSelected(null);
    } catch(e){ alert("Save failed"); }
  }

  // ─── Visible day range ────────────────────────────────────────────────────
  const vw = window.innerWidth - SW;
  const firstDI = Math.max(0, Math.floor(scrollL/CW) - BUFFER);
  const lastDI  = Math.min(TOTAL_DAYS-1, Math.ceil((scrollL+vw)/CW) + BUFFER);

  const TOTAL_H = HDR + rooms.length * RH;
  const rangeLabel = `${MONTH_SHORT[month]} ${year}`;

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <div style={{fontFamily:"'Segoe UI',Arial,sans-serif",height:"100vh",display:"flex",flexDirection:"column",background:"#f0f0f0",overflow:"hidden"}}>

      {/* ══ TOPBAR ════════════════════════════════════════════════ */}
      <div style={{background:"#2E9A2E",height:46,display:"flex",alignItems:"center",padding:"0 10px",gap:6,flexShrink:0}}>
        {["☰","🔍","↻","🏠"].map(ic=>(
          <button key={ic} style={{width:34,height:34,border:"none",background:"rgba(255,255,255,0.15)",borderRadius:4,cursor:"pointer",color:"#fff",fontSize:16}}>{ic}</button>
        ))}
        <div style={{flex:1}}/>
        <a href="/rooms" style={{color:"#c8e6c9",fontSize:12,marginRight:12,textDecoration:"none"}}>🛏 จัดการห้อง</a>
        <span style={{color:"#c8e6c9",fontSize:12,marginRight:8}}>Premium</span>
        <div style={{width:30,height:30,borderRadius:"50%",background:"rgba(0,0,0,0.2)",display:"flex",alignItems:"center",justifyContent:"center",color:"#fff",fontSize:13,fontWeight:700}}>J</div>
      </div>

      {/* ══ NAV BAR ═══════════════════════════════════════════════ */}
      <div style={{background:"#fff",borderBottom:"1px solid #ddd",display:"flex",alignItems:"center",gap:6,padding:"0 10px",height:42,flexShrink:0,flexWrap:"wrap"}}>
        <button onClick={prevMonth} style={NB}>‹</button>
        <span style={{fontSize:13,fontWeight:700,minWidth:100}}>{rangeLabel}</span>
        <button onClick={nextMonth} style={NB}>›</button>
        <button onClick={goToday} style={{padding:"3px 12px",borderRadius:4,border:"1px solid #bbb",background:"#fff",cursor:"pointer",fontSize:13,fontWeight:600}}>today</button>
        <div style={{width:1,height:20,background:"#ddd",margin:"0 2px"}}/>
        {MONTH_SHORT.map((m,i)=>(
          <button key={m} onClick={()=>jumpToMonth(i)} style={{padding:"3px 9px",border:"none",borderRadius:3,cursor:"pointer",fontSize:13,fontWeight:month===i?700:400,background:month===i?"#2E9A2E":"transparent",color:month===i?"#fff":"#444"}}>{m}</button>
        ))}
        <div style={{flex:1}}/>
        {[["calendar","📅"],["list","📋"],["dashboard","📊"]].map(([v,l])=>(
          <button key={v} onClick={()=>setView(v)} style={{padding:"4px 10px",border:"none",borderRadius:4,cursor:"pointer",background:view===v?"#e8f5e9":"transparent",color:view===v?"#2E9A2E":"#666",fontSize:12,fontWeight:600}}>{l}</button>
        ))}
        <button onClick={()=>{setForm({roomId:rooms[0]?.id||1,checkIn:todayStr,checkOut:ymd(addDays(today,1)),guestName:"",phone:"",guests:1,status:"confirmed"});setAddModal(true);}}
          style={{background:"#2E9A2E",color:"#fff",border:"none",borderRadius:4,padding:"5px 14px",cursor:"pointer",fontSize:13,fontWeight:700}}>+ Booking</button>
      </div>

      {/* ══ CALENDAR (Virtual Scroll) ════════════════════════════ */}
      {view==="calendar" && (
        <div style={{flex:1,display:"flex",overflow:"hidden"}}>

          {/* ── SIDEBAR (fixed left) ── */}
          <div style={{width:SW,flexShrink:0,display:"flex",flexDirection:"column",zIndex:20,boxShadow:"2px 0 4px rgba(0,0,0,0.08)"}}>
            {/* Corner */}
            <div style={{height:HDR,flexShrink:0,background:"#fff",borderRight:"2px solid #e0e0e0",borderBottom:"2px solid #e0e0e0",display:"flex",alignItems:"center",justifyContent:"center",fontSize:12,color:"#aaa"}}>
              ▼ {rooms.length}
            </div>
            {/* Room labels */}
            <div ref={sidebarRef} style={{flex:1,overflowY:"hidden"}}>
              {rooms.map((room,ri)=>(
                <div key={room.id} style={{
                  height:RH,background:ri%2===0?"#fff":"#fafafa",
                  borderRight:"2px solid #e0e0e0",borderBottom:"1px solid #ececec",
                  padding:"0 8px 0 10px",display:"flex",alignItems:"center",justifyContent:"space-between",
                  boxSizing:"border-box",
                }}>
                  <div>
                    <div style={{fontWeight:700,fontSize:13,color:"#222"}}>{room.name}</div>
                    <div style={{display:"flex",gap:5,marginTop:1}}>
                      <span style={{fontSize:12,color:"#999"}}>🛏</span>
                      <span style={{fontSize:11,color:"#999"}}>👤 {room.capacity}</span>
                    </div>
                  </div>
                  <div style={{display:"flex",gap:3}}>
                    <span style={{fontSize:13,color:"#ccc",cursor:"pointer"}}>⊗</span>
                    <span style={{fontSize:13,color:"#ccc",cursor:"pointer"}}>☻</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* ── SCROLLABLE GRID ── */}
          <div
            ref={calRef}
            style={{flex:1,overflow:"auto",position:"relative",cursor:"default"}}
            onScroll={onScroll}
            onClick={e=>{
              if (!calRef.current) return;
              const rect = calRef.current.getBoundingClientRect();
              const x = e.clientX - rect.left + calRef.current.scrollLeft;
              const y2 = e.clientY - rect.top + calRef.current.scrollTop;
              if (y2 < HDR) return;
              const dayI  = Math.floor(x/CW);
              const roomI = Math.floor((y2-HDR)/RH);
              if (roomI < 0 || roomI >= rooms.length) return;
              const d    = dateFromDI(Math.max(0,dayI));
              const room = rooms[roomI];
              const ds   = ymd(d);
              const bk = bookings.find(b=>b.roomId===room.id && ds>=b.checkIn && ds<b.checkOut)
                      || bookings.find(b=>b.roomId===room.id && ds===b.checkOut);
              if (bk) { setSelected(bk); setModalTab("booking"); }
              else {
                setForm({roomId:room.id,checkIn:ds,checkOut:ymd(addDays(d,1)),guestName:"",phone:"",guests:1,status:"confirmed"});
                setAddModal(true);
              }
            }}
          >
            <div style={{position:"relative",width:TOTAL_DAYS*CW,height:HDR+rooms.length*RH}}>

              {/* ── DATE HEADER (sticky top) ── */}
              <div style={{position:"sticky",top:0,width:TOTAL_DAYS*CW,height:HDR,zIndex:10,background:"#fff",borderBottom:"2px solid #e0e0e0"}}>
                {Array.from({length:lastDI-firstDI+1},(_,k)=>{
                  const i = firstDI+k;
                  const d = dateFromDI(i);
                  const isT=ymd(d)===todayStr, isWE=d.getDay()===0||d.getDay()===6, isFirst=d.getDate()===1;
                  return (
                    <div key={i} style={{
                      position:"absolute",left:i*CW,top:0,width:CW,height:HDR,
                      background:isT?"#e8f5e9":isWE?"#f5f5f5":"#fff",
                      color:isT?"#2E9A2E":isWE?"#e57373":"#555",
                      borderLeft:isFirst?"2px solid #c8e6c9":"1px solid #ececec",
                      display:"flex",flexDirection:"column",justifyContent:"flex-end",alignItems:"center",
                      paddingBottom:2,boxSizing:"border-box",fontSize:10,
                    }}>
                      {isFirst && <div style={{fontSize:9,fontWeight:700,color:"#2E9A2E",letterSpacing:0.3}}>{MONTH_SHORT[d.getMonth()]} {d.getFullYear()}</div>}
                      <div style={{fontWeight:600}}>{DAY_SHORT[d.getDay()]}</div>
                      <div style={{fontSize:15,fontWeight:isT?800:500}}>{d.getDate()}</div>
                    </div>
                  );
                })}
              </div>

              {/* ── ROW BACKGROUNDS ── */}
              {rooms.map((room,ri)=>(
                <div key={room.id} style={{
                  position:"absolute",left:0,top:HDR+ri*RH,width:TOTAL_DAYS*CW,height:RH,
                  background:ri%2===0?"transparent":"rgba(0,0,0,0.015)",
                  borderBottom:"1px solid #f0f0f0",
                  pointerEvents:"none",
                }}/>
              ))}

              {/* ── GRID LINES ── */}
              <div style={{
                position:"absolute",top:HDR,left:0,right:0,bottom:0,
                backgroundImage:`repeating-linear-gradient(to right,#ebebeb 0,#ebebeb 1px,transparent 1px,transparent ${CW}px)`,
                backgroundSize:`${CW}px 100%`,
                pointerEvents:"none",
              }}/>

              {/* ── WEEKEND SHADING (visible range only) ── */}
              {Array.from({length:lastDI-firstDI+1},(_,k)=>{
                const i = firstDI+k;
                const d = dateFromDI(i);
                if (d.getDay()!==0 && d.getDay()!==6) return null;
                return (
                  <div key={i} style={{
                    position:"absolute",left:i*CW,top:HDR,width:CW,height:rooms.length*RH,
                    background:"rgba(0,0,0,0.02)",pointerEvents:"none",
                  }}/>
                );
              })}

              {/* ── TODAY LINE ── */}
              {(()=>{
                const todayDI = di(todayStr);
                return (
                  <div style={{
                    position:"absolute",left:todayDI*CW,top:HDR,width:CW,height:rooms.length*RH,
                    background:"rgba(46,154,46,0.05)",pointerEvents:"none",
                  }}/>
                );
              })()}

              {/* ── BOOKING BARS ── */}
              {rooms.flatMap((room,ri)=>{
                const visStart = ymd(dateFromDI(Math.max(0,firstDI-1)));
                const visEnd   = ymd(dateFromDI(Math.min(TOTAL_DAYS-1,lastDI+1)));
                return bookings
                  .filter(b=>b.roomId===room.id && b.checkIn<visEnd && b.checkOut>visStart)
                  .map(bk=>{
                    const sc = STATUS[bk.status]||STATUS.confirmed;
                    const startDI = di(bk.checkIn);
                    const endDI   = di(bk.checkOut);
                    const left = startDI*CW + 1;
                    const w    = (endDI-startDI)*CW + SK - 2;
                    const top  = HDR + ri*RH + BAR_T;
                    const clip = `polygon(${SK}px 0%,100% 0%,calc(100% - ${SK}px) 100%,0% 100%)`;
                    return (
                      <div key={bk.id}
                        onClick={e=>{e.stopPropagation();setSelected(bk);setModalTab("booking");}}
                        style={{position:"absolute",left,top,width:w,height:BAR_H,background:sc.bg,clipPath:clip,cursor:"pointer",zIndex:7}}
                      >
                        <span style={{
                          position:"absolute",left:SK+4,top:"50%",transform:"translateY(-50%)",
                          fontSize:11,fontWeight:700,whiteSpace:"nowrap",overflow:"hidden",
                          maxWidth:w-SK-10,
                          color:bk.status==="pending"?"#5a4000":"#fff",
                          textShadow:bk.status==="pending"?"none":"0 1px 2px rgba(0,0,0,0.25)",
                        }}>{bk.guestName}</span>
                      </div>
                    );
                  });
              })}

            </div>
          </div>
        </div>
      )}

      {/* ══ LIST VIEW ═════════════════════════════════════════════ */}
      {view==="list" && (
        <div style={{flex:1,overflow:"auto",padding:16}}>
          <div style={{background:"#fff",borderRadius:8,boxShadow:"0 1px 4px rgba(0,0,0,0.08)",overflow:"hidden"}}>
            <table style={{width:"100%",borderCollapse:"collapse"}}>
              <thead>
                <tr style={{background:"#f5f5f5"}}>
                  {["Guest","Room","Check-In","Check-Out","Nights","Status","Total"].map(h=>(
                    <th key={h} style={{padding:"10px 14px",textAlign:"left",fontSize:12,color:"#888",fontWeight:600}}>{h.toUpperCase()}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {bookings.slice().sort((a,b)=>b.checkIn.localeCompare(a.checkIn)).map(b=>{
                  const room=rooms.find(r=>r.id===b.roomId);
                  const sc=STATUS[b.status]||STATUS.confirmed;
                  return (
                    <tr key={b.id} style={{borderTop:"1px solid #f0f0f0",cursor:"pointer"}}
                      onClick={()=>{setSelected(b);setModalTab("booking");}}
                      onMouseEnter={e=>e.currentTarget.style.background="#f9f9f9"}
                      onMouseLeave={e=>e.currentTarget.style.background="transparent"}>
                      <td style={{padding:"11px 14px",fontWeight:600,fontSize:14}}>{b.guestName}</td>
                      <td style={{padding:"11px 14px",color:"#666",fontSize:13}}>{room?.name}</td>
                      <td style={{padding:"11px 14px",fontSize:13}}>{b.checkIn}</td>
                      <td style={{padding:"11px 14px",fontSize:13}}>{b.checkOut}</td>
                      <td style={{padding:"11px 14px",fontSize:13}}>{diffDays(b.checkIn,b.checkOut)}</td>
                      <td style={{padding:"11px 14px"}}>
                        <span style={{background:sc.bg,color:b.status==="pending"?"#5a4000":"#fff",padding:"3px 10px",borderRadius:10,fontSize:12,fontWeight:600}}>{sc.label}</span>
                      </td>
                      <td style={{padding:"11px 14px",fontWeight:700}}>฿{b.total?.toLocaleString()}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ══ DASHBOARD ═════════════════════════════════════════════ */}
      {view==="dashboard" && (
        <div style={{flex:1,overflow:"auto",padding:16,display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:14,alignContent:"start"}}>
          {[
            ["🛏","Rooms",`${rooms.length} rooms`,"#2E9A2E"],
            ["📋","Bookings",bookings.length,"#3b82f6"],
            ["💰","Revenue","฿"+bookings.reduce((s,b)=>s+(b.total||0),0).toLocaleString(),"#f59e0b"],
            ["📊","Avg nights",(bookings.reduce((s,b)=>s+diffDays(b.checkIn,b.checkOut),0)/Math.max(bookings.length,1)).toFixed(1),"#8b5cf6"],
          ].map(([icon,label,val,color])=>(
            <div key={label} style={{background:"#fff",borderRadius:10,padding:18,boxShadow:"0 1px 4px rgba(0,0,0,0.07)",display:"flex",alignItems:"center",gap:14}}>
              <div style={{width:46,height:46,borderRadius:12,background:color+"18",display:"flex",alignItems:"center",justifyContent:"center",fontSize:22}}>{icon}</div>
              <div>
                <div style={{fontSize:11,color:"#aaa",fontWeight:500,marginBottom:2}}>{label}</div>
                <div style={{fontSize:22,fontWeight:800,color}}>{val}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ══ MODAL: VIEW BOOKING ═══════════════════════════════════ */}
      {selected && (()=>{
        const room=rooms.find(r=>r.id===selected.roomId);
        const nights=diffDays(selected.checkIn,selected.checkOut);
        const BSTATUS=[
          {key:"checkedout",color:"#e8a0a0",label:"Lack of payment"},
          {key:"pending",   color:"#FFD000",label:"Down payment made"},
          {key:"confirmed", color:"#2E9A2E",label:"Fully paid"},
          {key:"cancelled", color:"#9b59b6",label:"Cancelled"},
        ];
        return (
          <div style={OV} onClick={()=>setSelected(null)}>
            <div style={{background:"#fff",borderRadius:4,width:"88vw",maxWidth:860,maxHeight:"91vh",overflowY:"auto",boxShadow:"0 8px 40px rgba(0,0,0,0.22)",display:"flex",flexDirection:"column"}} onClick={e=>e.stopPropagation()}>
              <div style={{padding:"14px 20px 0",borderBottom:"1px solid #e8e8e8"}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:10}}>
                  <div>
                    <div style={{fontWeight:700,fontSize:17,color:"#111"}}>{selected.guestName}</div>
                    <div style={{fontSize:12,color:"#aaa",marginTop:1}}>#{String(selected.id).padStart(8,"0")}</div>
                    <div style={{display:"flex",gap:8,marginTop:8}}>
                      <span style={{background:"#f0f0f0",border:"1px solid #ccc",borderRadius:3,padding:"2px 10px",fontSize:12}}>{room?.name}</span>
                      <span style={{background:"#2E9A2E",color:"#fff",borderRadius:3,padding:"3px 12px",fontSize:12,fontWeight:700}}>
                        {BSTATUS.find(s=>s.key===selected.status)?.label||"Fully paid"}
                      </span>
                    </div>
                  </div>
                  <div style={{display:"flex",gap:5}}>
                    <button onClick={saveSelected} style={{background:"#2E9A2E",color:"#fff",border:"none",borderRadius:3,padding:"0 16px",height:32,cursor:"pointer",fontWeight:700,fontSize:13}}>💾 Save</button>
                    <button onClick={()=>deleteBooking(selected.id)} style={{width:32,height:32,border:"1px solid #eee",background:"#fff",borderRadius:3,cursor:"pointer",color:"#e53935"}}>🗑</button>
                    <button onClick={()=>setSelected(null)} style={{width:32,height:32,border:"1px solid #eee",background:"#fff",borderRadius:3,cursor:"pointer",fontSize:17,color:"#888"}}>✕</button>
                  </div>
                </div>
                <div style={{display:"flex"}}>
                  {[["booking","📅 Booking"],["client","👤 Client"],["details","📄 Details"],["invoices","📋 Invoices"]].map(([k,l])=>(
                    <button key={k} onClick={()=>setModalTab(k)} style={{padding:"9px 22px",border:"none",background:"none",cursor:"pointer",fontSize:13,fontWeight:modalTab===k?700:400,color:modalTab===k?"#2E9A2E":"#666",borderBottom:modalTab===k?"2.5px solid #2E9A2E":"2.5px solid transparent"}}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>
              <div style={{padding:"20px 24px",flex:1,overflowY:"auto"}}>
                {modalTab==="booking" && (
                  <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:28}}>
                    <div>
                      <div style={ST}>Term</div>
                      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:14}}>
                        {[["From",selected.checkIn],["To",selected.checkOut]].map(([l,v])=>(
                          <div key={l}>
                            <div style={FL}>{l}</div>
                            <input type="date" value={v||""} readOnly style={{width:"100%",padding:"7px 6px",border:"1px solid #d0d0d0",borderRadius:3,fontSize:12,outline:"none",background:"#fafafa"}}/>
                          </div>
                        ))}
                      </div>
                      <div style={FL}>Number of nights</div>
                      <div style={{display:"flex",border:"1px solid #d0d0d0",borderRadius:3,overflow:"hidden",marginBottom:16}}>
                        <button style={SB}>−</button>
                        <span style={{flex:1,textAlign:"center",fontSize:14,display:"flex",alignItems:"center",justifyContent:"center"}}>{nights}</span>
                        <button style={{...SB,borderRight:"none",borderLeft:"1px solid #e0e0e0"}}>+</button>
                      </div>
                      <div style={ST}>Booking status</div>
                      {BSTATUS.map(s=>(
                        <div key={s.key} onClick={()=>updateStatus(selected.id,s.key)}
                          style={{display:"flex",alignItems:"center",gap:8,padding:"7px 8px",borderRadius:4,marginBottom:3,cursor:"pointer",background:selected.status===s.key?"#f0f7f0":"transparent",border:selected.status===s.key?"1px solid #c8e6c9":"1px solid transparent"}}>
                          <div style={{width:18,height:18,borderRadius:"50%",background:s.color,flexShrink:0,outline:selected.status===s.key?"2px solid #2E9A2E":"none",outlineOffset:1,display:"flex",alignItems:"center",justifyContent:"center"}}>
                            {selected.status===s.key&&<div style={{width:7,height:7,borderRadius:"50%",background:"#fff"}}/>}
                          </div>
                          <span style={{fontSize:13,color:"#333"}}>{s.label}</span>
                        </div>
                      ))}
                      <div style={{...ST,marginTop:16}}>Number of guests</div>
                      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:14}}>
                        {[["Adults",selected.guests],["Children",0]].map(([l,v])=>(
                          <div key={l}>
                            <div style={FL}>{l}</div>
                            <div style={{display:"flex",border:"1px solid #d0d0d0",borderRadius:3,overflow:"hidden"}}>
                              <button style={SB}>−</button>
                              <span style={{flex:1,textAlign:"center",fontSize:13,display:"flex",alignItems:"center",justifyContent:"center"}}>{v}</span>
                              <button style={{...SB,borderRight:"none",borderLeft:"1px solid #e0e0e0"}}>+</button>
                            </div>
                          </div>
                        ))}
                      </div>
                      <div style={ST}>Room</div>
                      <div style={{display:"flex",border:"1px solid #d0d0d0",borderRadius:3,overflow:"hidden"}}>
                        <span style={{padding:"0 8px",display:"flex",alignItems:"center",fontSize:15}}>🛏</span>
                        <select defaultValue={selected.roomId} style={{flex:1,padding:"8px 4px",border:"none",outline:"none",fontSize:13,background:"transparent"}}>
                          {rooms.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
                        </select>
                      </div>
                    </div>
                    <div>
                      <div style={ST}>Price</div>
                      {[["Final price",selected.total],["Price per day",room?.price_per_night],["Down payment",""],["Payment on place",""],["Deposit",""],["Local tax",""]].map(([l,v])=>(
                        <div key={l} style={{marginBottom:12}}>
                          <div style={FL}>{l}</div>
                          <div style={{display:"flex",border:"1px solid #d0d0d0",borderRadius:3,overflow:"hidden"}}>
                            <input type="number" defaultValue={v||""} placeholder="0.00" style={{flex:1,padding:"7px 8px",border:"none",outline:"none",fontSize:13,textAlign:"right"}}/>
                            <span style={{padding:"0 8px",fontSize:12,color:"#888",borderLeft:"1px solid #e0e0e0",display:"flex",alignItems:"center"}}>THB</span>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div>
                      <div style={{display:"flex",justifyContent:"space-between",marginBottom:12}}>
                        <div style={ST}>Additional services</div>
                        <button style={{width:24,height:24,background:"#2E9A2E",color:"#fff",border:"none",borderRadius:3,cursor:"pointer",fontSize:18,lineHeight:1}}>+</button>
                      </div>
                      <div style={{color:"#ccc",fontSize:12,textAlign:"center",marginTop:50}}>No services added</div>
                    </div>
                  </div>
                )}
                {modalTab==="client" && (
                  <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:32}}>
                    <div>
                      <div style={ST}>Main guest</div>
                      <div style={{display:"flex",border:"1px solid #d0d0d0",borderRadius:3,overflow:"hidden",marginBottom:16}}>
                        <input defaultValue={selected.guestName} style={{flex:1,padding:"8px 10px",border:"none",outline:"none",fontSize:13}}/>
                      </div>
                      <div style={FL}>Phone</div>
                      <div style={{display:"flex",border:"1px solid #d0d0d0",borderRadius:3,overflow:"hidden",marginBottom:16}}>
                        <input defaultValue={selected.phone} style={{flex:1,padding:"8px 10px",border:"none",outline:"none",fontSize:13}}/>
                        <button style={IFB}>📞</button><button style={IFB}>💬</button>
                      </div>
                      <div style={FL}>Email</div>
                      <div style={{display:"flex",border:"1px solid #d0d0d0",borderRadius:3,overflow:"hidden"}}>
                        <input style={{flex:1,padding:"8px 10px",border:"none",outline:"none",fontSize:13}}/>
                        <button style={IFB}>✉️</button>
                      </div>
                    </div>
                    <div>
                      <div style={ST}>Company</div>
                      <input placeholder="Enter company name" style={{width:"100%",padding:"8px 10px",border:"1px solid #d0d0d0",borderRadius:3,fontSize:13,outline:"none"}}/>
                    </div>
                  </div>
                )}
                {modalTab==="details" && (
                  <div style={{maxWidth:380}}>
                    <div style={ST}>Other</div>
                    <div style={FL}>Notes</div>
                    <textarea rows={4} style={{width:"100%",padding:"8px 10px",border:"1px solid #d0d0d0",borderRadius:3,fontSize:13,outline:"none",resize:"vertical",boxSizing:"border-box",marginBottom:14,fontFamily:"inherit"}}/>
                    <div style={FL}>Registration</div>
                    <select style={{width:"100%",padding:"8px 10px",border:"1px solid #d0d0d0",borderRadius:3,fontSize:13,outline:"none",marginBottom:14}}>
                      <option>Lack</option><option>Full</option>
                    </select>
                    <div style={FL}>Board</div>
                    <select style={{width:"100%",padding:"8px 10px",border:"1px solid #d0d0d0",borderRadius:3,fontSize:13,outline:"none",marginBottom:14}}>
                      <option>OV - no board</option><option>Breakfast</option><option>Half board</option><option>Full board</option>
                    </select>
                    <div style={FL}>Entrance code</div>
                    <input style={{width:"100%",padding:"8px 10px",border:"1px solid #d0d0d0",borderRadius:3,fontSize:13,outline:"none",boxSizing:"border-box"}}/>
                  </div>
                )}
                {modalTab==="invoices" && (
                  <div>
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",paddingBottom:12,borderBottom:"1px solid #eee"}}>
                      <span style={{fontWeight:600,fontSize:13}}>Invoice</span>
                      <button style={{width:26,height:26,background:"#2E9A2E",color:"#fff",border:"none",borderRadius:3,cursor:"pointer",fontSize:16}}>+</button>
                    </div>
                    <div style={{color:"#ccc",textAlign:"center",marginTop:60,fontSize:13}}>No invoices yet</div>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* ══ MODAL: ADD BOOKING ════════════════════════════════════ */}
      {addModal && (()=>{
        const addTab = form.tab||"booking";
        const selRoom = rooms.find(r=>r.id===parseInt(form.roomId))||rooms[0];
        const nights = form.checkIn&&form.checkOut&&form.checkIn<form.checkOut ? diffDays(form.checkIn,form.checkOut) : 0;
        const BSTATUS=[
          {key:"checkedout",color:"#e8a0a0",label:"Lack of payment"},
          {key:"pending",   color:"#FFD000",label:"Down payment made"},
          {key:"confirmed", color:"#2E9A2E",label:"Fully paid"},
          {key:"cancelled", color:"#9b59b6",label:"Cancelled"},
          {key:"unavailable",color:"#aaa",  label:"Unavailable"},
        ];
        return (
          <div style={OV} onClick={()=>setAddModal(false)}>
            <div style={{background:"#fff",borderRadius:4,width:"90vw",maxWidth:900,maxHeight:"92vh",overflowY:"auto",boxShadow:"0 8px 40px rgba(0,0,0,0.22)",display:"flex",flexDirection:"column"}} onClick={e=>e.stopPropagation()}>
              <div style={{padding:"14px 20px 0",borderBottom:"1px solid #e8e8e8"}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:10}}>
                  <div>
                    <div style={{fontWeight:700,fontSize:17}}>Add a reservation</div>
                    <div style={{display:"flex",gap:8,marginTop:8}}>
                      <span style={{background:"#f0f0f0",border:"1px solid #ccc",borderRadius:3,padding:"2px 10px",fontSize:12}}>{selRoom?.name}</span>
                      <span style={{background:BSTATUS.find(s=>s.key===(form.status||"confirmed"))?.color||"#2E9A2E",color:"#fff",borderRadius:3,padding:"3px 12px",fontSize:12,fontWeight:700}}>
                        {BSTATUS.find(s=>s.key===(form.status||"confirmed"))?.label}
                      </span>
                    </div>
                  </div>
                  <div style={{display:"flex",gap:5}}>
                    <button onClick={saveBooking} disabled={saving} style={{background:"#2E9A2E",color:"#fff",border:"none",borderRadius:3,padding:"0 18px",height:32,cursor:"pointer",fontWeight:700,fontSize:13}}>
                      💾 {saving?"Saving...":"Save"}
                    </button>
                    <button onClick={()=>setAddModal(false)} style={{width:32,height:32,border:"1px solid #eee",background:"#fff",borderRadius:3,cursor:"pointer",fontSize:17,color:"#888"}}>✕</button>
                  </div>
                </div>
                <div style={{display:"flex"}}>
                  {[["booking","📅 Booking"],["client","👤 Client"],["details","📄 Details"],["invoices","📋 Invoices"]].map(([k,l])=>(
                    <button key={k} onClick={()=>setForm(p=>({...p,tab:k}))} style={{padding:"9px 22px",border:"none",background:"none",cursor:"pointer",fontSize:13,fontWeight:addTab===k?700:400,color:addTab===k?"#2E9A2E":"#666",borderBottom:addTab===k?"2.5px solid #2E9A2E":"2.5px solid transparent"}}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>
              <div style={{padding:"20px 24px",flex:1,overflowY:"auto"}}>
                {addTab==="booking" && (
                  <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:28}}>
                    <div>
                      <div style={ST}>Term</div>
                      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:14}}>
                        <div>
                          <div style={FL}>From</div>
                          <input type="date" value={form.checkIn||""} onChange={e=>setForm(p=>({...p,checkIn:e.target.value}))} style={{width:"100%",padding:"7px 6px",border:"1px solid #d0d0d0",borderRadius:3,fontSize:12,outline:"none"}}/>
                        </div>
                        <div>
                          <div style={FL}>To</div>
                          <input type="date" value={form.checkOut||""} onChange={e=>setForm(p=>({...p,checkOut:e.target.value}))} style={{width:"100%",padding:"7px 6px",border:"1px solid #d0d0d0",borderRadius:3,fontSize:12,outline:"none"}}/>
                        </div>
                      </div>
                      <div style={FL}>Number of nights</div>
                      <div style={{display:"flex",border:"1px solid #d0d0d0",borderRadius:3,overflow:"hidden",marginBottom:16}}>
                        <button onClick={()=>{if(nights>1&&form.checkOut){const d=new Date(form.checkOut);d.setDate(d.getDate()-1);setForm(p=>({...p,checkOut:ymd(d)}));}}} style={SB}>−</button>
                        <span style={{flex:1,textAlign:"center",fontSize:14,display:"flex",alignItems:"center",justifyContent:"center"}}>{nights}</span>
                        <button onClick={()=>{if(form.checkOut){const d=new Date(form.checkOut);d.setDate(d.getDate()+1);setForm(p=>({...p,checkOut:ymd(d)}));}}} style={{...SB,borderRight:"none",borderLeft:"1px solid #e0e0e0"}}>+</button>
                      </div>
                      <div style={ST}>Booking status</div>
                      {BSTATUS.map(s=>(
                        <div key={s.key} onClick={()=>setForm(p=>({...p,status:s.key}))}
                          style={{display:"flex",alignItems:"center",gap:8,padding:"7px 8px",borderRadius:4,marginBottom:3,cursor:"pointer",background:(form.status||"confirmed")===s.key?"#f0f7f0":"transparent",border:(form.status||"confirmed")===s.key?"1px solid #c8e6c9":"1px solid transparent"}}>
                          <div style={{width:18,height:18,borderRadius:"50%",background:s.color,flexShrink:0,outline:(form.status||"confirmed")===s.key?"2px solid #2E9A2E":"none",outlineOffset:1,display:"flex",alignItems:"center",justifyContent:"center"}}>
                            {(form.status||"confirmed")===s.key&&<div style={{width:7,height:7,borderRadius:"50%",background:"#fff"}}/>}
                          </div>
                          <span style={{fontSize:13,color:"#333"}}>{s.label}</span>
                        </div>
                      ))}
                      <div style={{...ST,marginTop:16}}>Number of guests</div>
                      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:14}}>
                        {[["Adults","guests",2],["Children","children",0]].map(([l,k,def])=>(
                          <div key={k}>
                            <div style={FL}>{l}</div>
                            <div style={{display:"flex",border:"1px solid #d0d0d0",borderRadius:3,overflow:"hidden"}}>
                              <button onClick={()=>setForm(p=>({...p,[k]:Math.max(0,(parseInt(p[k])||def)-1)}))} style={SB}>−</button>
                              <span style={{flex:1,textAlign:"center",fontSize:13,display:"flex",alignItems:"center",justifyContent:"center"}}>{form[k]||def}</span>
                              <button onClick={()=>setForm(p=>({...p,[k]:(parseInt(p[k])||def)+1}))} style={{...SB,borderRight:"none",borderLeft:"1px solid #e0e0e0"}}>+</button>
                            </div>
                          </div>
                        ))}
                      </div>
                      <div style={ST}>Room</div>
                      <div style={{display:"flex",border:"1px solid #d0d0d0",borderRadius:3,overflow:"hidden"}}>
                        <span style={{padding:"0 8px",display:"flex",alignItems:"center",fontSize:15}}>🛏</span>
                        <select value={form.roomId||rooms[0]?.id} onChange={e=>setForm(p=>({...p,roomId:parseInt(e.target.value)}))} style={{flex:1,padding:"8px 4px",border:"none",outline:"none",fontSize:13,background:"transparent"}}>
                          {rooms.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
                        </select>
                      </div>
                    </div>
                    <div>
                      <div style={ST}>Price</div>
                      {[["Final price",nights*(selRoom?.price_per_night||0)],["Price per day",selRoom?.price_per_night||""],["Down payment",""],["Payment on place",""],["Deposit",""],["Local tax",""]].map(([l,v])=>(
                        <div key={l} style={{marginBottom:12}}>
                          <div style={FL}>{l}</div>
                          <div style={{display:"flex",border:"1px solid #d0d0d0",borderRadius:3,overflow:"hidden"}}>
                            <input type="number" defaultValue={v||""} placeholder="0.00" style={{flex:1,padding:"7px 8px",border:"none",outline:"none",fontSize:13,textAlign:"right"}}/>
                            <span style={{padding:"0 8px",fontSize:12,color:"#888",borderLeft:"1px solid #e0e0e0",display:"flex",alignItems:"center"}}>THB</span>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div>
                      <div style={{display:"flex",justifyContent:"space-between",marginBottom:12}}>
                        <div style={ST}>Additional services</div>
                        <button style={{width:24,height:24,background:"#2E9A2E",color:"#fff",border:"none",borderRadius:3,cursor:"pointer",fontSize:18,lineHeight:1}}>+</button>
                      </div>
                      <div style={{color:"#ccc",fontSize:12,textAlign:"center",marginTop:50}}>No services added</div>
                    </div>
                  </div>
                )}
                {addTab==="client" && (
                  <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:32}}>
                    <div>
                      <div style={ST}>Main guest</div>
                      <div style={{display:"flex",border:"1px solid #d0d0d0",borderRadius:3,overflow:"hidden",marginBottom:16}}>
                        <input value={form.guestName||""} onChange={e=>setForm(p=>({...p,guestName:e.target.value}))} placeholder="Guest name" style={{flex:1,padding:"8px 10px",border:"none",outline:"none",fontSize:13}}/>
                      </div>
                      <div style={FL}>Phone</div>
                      <div style={{display:"flex",border:"1px solid #d0d0d0",borderRadius:3,overflow:"hidden",marginBottom:16}}>
                        <input value={form.phone||""} onChange={e=>setForm(p=>({...p,phone:e.target.value}))} style={{flex:1,padding:"8px 10px",border:"none",outline:"none",fontSize:13}}/>
                        <button style={IFB}>📞</button><button style={IFB}>💬</button>
                      </div>
                      <div style={FL}>Email</div>
                      <div style={{display:"flex",border:"1px solid #d0d0d0",borderRadius:3,overflow:"hidden"}}>
                        <input value={form.email||""} onChange={e=>setForm(p=>({...p,email:e.target.value}))} style={{flex:1,padding:"8px 10px",border:"none",outline:"none",fontSize:13}}/>
                        <button style={IFB}>✉️</button>
                      </div>
                    </div>
                    <div>
                      <div style={ST}>Company</div>
                      <input placeholder="Enter company name" style={{width:"100%",padding:"8px 10px",border:"1px solid #d0d0d0",borderRadius:3,fontSize:13,outline:"none"}}/>
                    </div>
                  </div>
                )}
                {addTab==="details" && (
                  <div style={{maxWidth:380}}>
                    <div style={ST}>Other</div>
                    <div style={FL}>Notes</div>
                    <textarea rows={4} style={{width:"100%",padding:"8px 10px",border:"1px solid #d0d0d0",borderRadius:3,fontSize:13,outline:"none",resize:"vertical",boxSizing:"border-box",marginBottom:14,fontFamily:"inherit"}}/>
                    <div style={FL}>Registration</div>
                    <select style={{width:"100%",padding:"8px 10px",border:"1px solid #d0d0d0",borderRadius:3,fontSize:13,outline:"none",marginBottom:14}}>
                      <option>Lack</option><option>Full</option>
                    </select>
                    <div style={FL}>Board</div>
                    <select style={{width:"100%",padding:"8px 10px",border:"1px solid #d0d0d0",borderRadius:3,fontSize:13,outline:"none",marginBottom:14}}>
                      <option>OV - no board</option><option>Breakfast</option><option>Half board</option><option>Full board</option>
                    </select>
                    <div style={FL}>Entrance code</div>
                    <input style={{width:"100%",padding:"8px 10px",border:"1px solid #d0d0d0",borderRadius:3,fontSize:13,outline:"none",boxSizing:"border-box"}}/>
                  </div>
                )}
                {addTab==="invoices" && (
                  <div>
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",paddingBottom:12,borderBottom:"1px solid #eee"}}>
                      <span style={{fontWeight:600,fontSize:13}}>Invoice</span>
                      <button style={{width:26,height:26,background:"#2E9A2E",color:"#fff",border:"none",borderRadius:3,cursor:"pointer",fontSize:16}}>+</button>
                    </div>
                    <div style={{color:"#ccc",textAlign:"center",marginTop:60,fontSize:13}}>No invoices yet</div>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

    </div>
  );
}

// ─── Shared styles ────────────────────────────────────────────────────────────
const NB  = {padding:"2px 8px",border:"1px solid #ddd",borderRadius:3,background:"#fff",cursor:"pointer",fontSize:14,color:"#555"};
const OV  = {position:"fixed",inset:0,background:"rgba(0,0,0,0.45)",backdropFilter:"blur(2px)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:100};
const ST  = {fontSize:12,color:"#666",fontWeight:700,letterSpacing:0.3,marginBottom:8,display:"block"};
const FL  = {fontSize:12,color:"#888",marginBottom:4};
const SB  = {width:32,height:34,border:"none",background:"#f5f5f5",cursor:"pointer",fontSize:16,borderRight:"1px solid #e0e0e0",flexShrink:0};
const IFB = {padding:"0 10px",border:"none",background:"#f5f5f5",cursor:"pointer",fontSize:14,borderLeft:"1px solid #e0e0e0"};
