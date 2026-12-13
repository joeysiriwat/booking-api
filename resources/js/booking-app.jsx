import React, { useState, useEffect, useRef, useCallback } from "react";

// ─── Config ───────────────────────────────────────────────────────────────────
const API = import.meta.env.VITE_API_URL || "";

// ─── Auth / API helper (Sanctum SPA cookie-based) ──────────────────────────────
function getCookie(name) {
  const m = document.cookie.match(new RegExp("(^|;\\s*)" + name + "=([^;]*)"));
  return m ? decodeURIComponent(m[2]) : null;
}

let _csrfReady = false;
async function ensureCsrf() {
  if (_csrfReady) return;
  await fetch(`${API}/sanctum/csrf-cookie`, { credentials: "include" });
  _csrfReady = true;
}

// global handler ที่จะถูกเรียกเมื่อเจอ 401 (ตั้งใน App)
let _onUnauthorized = () => {};
function setUnauthorizedHandler(fn) { _onUnauthorized = fn; }

// wrapper รอบ fetch: แนบ credentials + CSRF token + จัดการ 401 อัตโนมัติ
async function apiFetch(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    await ensureCsrf();
  }
  const headers = {
    Accept: "application/json",
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(options.headers || {}),
  };
  const xsrf = getCookie("XSRF-TOKEN");
  if (xsrf) headers["X-XSRF-TOKEN"] = xsrf;

  const res = await fetch(`${API}${path}`, {
    ...options,
    headers,
    credentials: "include",
  });

  if (res.status === 401) _onUnauthorized();
  return res;
}

// ─── Constants ────────────────────────────────────────────────────────────────
const SW=110, CW=44, RH=44, HDR=48, SK=14, BAR_H=32, BAR_T=6;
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
  const [hoverCell,setHoverCell]= useState(null);
  const [datePickerOpen,setDatePickerOpen]=useState(false);
  const [pickerDate,setPickerDate]= useState(today);   // วันที่เลือกใน picker
  const [pickerYM,  setPickerYM]  = useState({y:today.getFullYear(),m:today.getMonth()}); // เดือนกำลังดู
  const [authUser, setAuthUser] = useState(null);   // user ที่ login อยู่
  const [authLoading,setAuthLoading]=useState(true); // กำลังเช็ค session
  const [loginForm,setLoginForm]= useState({email:"",password:""});
  const [loginErr, setLoginErr] = useState("");
  const [loginBusy,setLoginBusy]= useState(false);
  const [otpChallenge,setOtpChallenge]= useState(null); // {challenge_token, ref_code, phone_masked, trusted_device_days}
  const [otpCode,  setOtpCode]  = useState("");
  const [trustDevice,setTrustDevice]= useState(false);
  const [otpExpiresIn,setOtpExpiresIn]= useState(0);
  const [otpResendIn,setOtpResendIn]= useState(0);
  const [otpResending,setOtpResending]= useState(false);
  const [userModal,setUserModal]= useState(false);  // modal จัดการผู้ใช้
  const [users,    setUsers]    = useState([]);
  const [userForm, setUserForm] = useState({name:"",email:"",phone:"",password:"",role:"staff"});
  const [editId,   setEditId]   = useState(null);   // null = โหมดสร้าง, มีค่า = โหมดแก้ไข
  const [userBusy, setUserBusy] = useState(false);
  const [userErr,  setUserErr]  = useState("");

  const calRef       = useRef(null);
  const fetchedMths  = useRef(new Set());
  const fromNav      = useRef(false);  // true = nav caused month change, not scroll

  const todayStr = ymd(today);

  // ─── Auth: เช็ค session ตอนเปิดแอป + ตั้ง 401 handler ──────────────────────
  useEffect(() => {
    setUnauthorizedHandler(() => setAuthUser(null));
    apiFetch(`/api/me`)
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data?.user) setAuthUser(data.user); })
      .catch(()=>{})
      .finally(()=> setAuthLoading(false));
  }, []);

  // นับถอยหลังอายุ OTP และ cooldown ปุ่มขอรหัสใหม่
  useEffect(() => {
    if (!otpChallenge) return;
    const t = setInterval(() => {
      setOtpExpiresIn(s => (s > 0 ? s - 1 : 0));
      setOtpResendIn(s => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [otpChallenge?.challenge_token]);

  function resetOtpFlow() {
    setOtpChallenge(null);
    setOtpCode("");
    setTrustDevice(false);
    setOtpExpiresIn(0);
    setOtpResendIn(0);
    setLoginErr("");
  }

  async function doLogin() {
    if (!loginForm.email || !loginForm.password) return;
    setLoginBusy(true); setLoginErr("");
    try {
      const res = await apiFetch(`/api/login`, {
        method:"POST",
        body: JSON.stringify(loginForm),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.otp_required) {
          setOtpChallenge({
            challenge_token: data.challenge_token,
            ref_code: data.ref_code,
            phone_masked: data.phone_masked,
            trusted_device_days: data.trusted_device_days || 30,
          });
          setOtpCode("");
          setOtpExpiresIn(data.expires_in || 300);
          setOtpResendIn(data.resend_after || 60);
        } else {
          setAuthUser(data.user);
          setLoginForm({email:"",password:""});
          resetOtpFlow();
        }
      } else {
        const err = await res.json().catch(()=>({}));
        setLoginErr(err.message || "เข้าสู่ระบบไม่สำเร็จ");
      }
    } catch(e){ setLoginErr("เชื่อมต่อไม่ได้: "+e.message); }
    finally { setLoginBusy(false); }
  }

  async function doVerifyOtp() {
    if (!otpChallenge || otpCode.length !== 6) return;
    setLoginBusy(true); setLoginErr("");
    try {
      const res = await apiFetch(`/api/login/otp/verify`, {
        method:"POST",
        body: JSON.stringify({
          challenge_token: otpChallenge.challenge_token,
          code: otpCode,
          trust_device: trustDevice,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setAuthUser(data.user);
        setLoginForm({email:"",password:""});
        resetOtpFlow();
      } else {
        const err = await res.json().catch(()=>({}));
        setLoginErr(err.message || "รหัส OTP ไม่ถูกต้อง");
      }
    } catch(e){ setLoginErr("เชื่อมต่อไม่ได้: "+e.message); }
    finally { setLoginBusy(false); }
  }

  async function doResendOtp() {
    if (!otpChallenge || otpResendIn > 0 || otpResending) return;
    setOtpResending(true); setLoginErr("");
    try {
      const res = await apiFetch(`/api/login/otp/resend`, {
        method:"POST",
        body: JSON.stringify({ challenge_token: otpChallenge.challenge_token }),
      });
      if (res.ok) {
        const data = await res.json();
        setOtpChallenge({
          challenge_token: data.challenge_token,
          ref_code: data.ref_code,
          phone_masked: data.phone_masked,
          trusted_device_days: data.trusted_device_days || 30,
        });
        setOtpCode("");
        setOtpExpiresIn(data.expires_in || 300);
        setOtpResendIn(data.resend_after || 60);
      } else {
        const err = await res.json().catch(()=>({}));
        if (err.retry_after) setOtpResendIn(err.retry_after);
        setLoginErr(err.message || "ไม่สามารถส่งรหัส OTP ใหม่ได้");
      }
    } catch(e){ setLoginErr("เชื่อมต่อไม่ได้: "+e.message); }
    finally { setOtpResending(false); }
  }

  async function doLogout() {
    try { await apiFetch(`/api/logout`, {method:"POST"}); } catch(e){}
    setAuthUser(null);
  }

  // ─── User management (admin) ──────────────────────────────────────────────
  async function openUserModal() {
    setUserModal(true);
    setUserErr("");
    try {
      const res = await apiFetch(`/api/users`);
      if (res.ok) setUsers(await res.json());
    } catch(e){ setUserErr("โหลดรายชื่อไม่สำเร็จ"); }
  }

  async function createUser() {
    if (!userForm.name||!userForm.email||!userForm.password) {
      setUserErr("กรอกข้อมูลให้ครบ"); return;
    }
    setUserBusy(true); setUserErr("");
    try {
      const payload = {
        ...userForm,
        phone: userForm.phone.trim() || null,
      };
      const res = await apiFetch(`/api/users`, {
        method:"POST",
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const u = await res.json();
        setUsers(p=>[...p,u]);
        resetUserForm();
      } else {
        const err = await res.json().catch(()=>({}));
        setUserErr(err.message || (err.errors ? Object.values(err.errors).flat().join("\n") : "สร้างไม่สำเร็จ"));
      }
    } catch(e){ setUserErr("เชื่อมต่อไม่ได้"); }
    finally { setUserBusy(false); }
  }

  function startEdit(u) {
    setEditId(u.id);
    setUserForm({name:u.name, email:u.email, phone:u.phone||"", password:"", role:u.role});
    setUserErr("");
  }

  function resetUserForm() {
    setEditId(null);
    setUserForm({name:"",email:"",phone:"",password:"",role:"staff"});
    setUserErr("");
  }

  async function updateUser() {
    if (!userForm.name||!userForm.email) {
      setUserErr("กรอกชื่อและอีเมลให้ครบ"); return;
    }
    setUserBusy(true); setUserErr("");
    try {
      const body = {
        name: userForm.name,
        email: userForm.email,
        phone: userForm.phone.trim() || null,
        role: userForm.role,
      };
      if (userForm.password) body.password = userForm.password;  // เว้นว่าง = ไม่เปลี่ยนรหัส
      const res = await apiFetch(`/api/users/${editId}`, {
        method:"PUT",
        body: JSON.stringify(body),
      });
      if (res.ok) {
        const u = await res.json();
        setUsers(p=>p.map(x=>x.id===u.id?u:x));
        resetUserForm();
      } else {
        const err = await res.json().catch(()=>({}));
        setUserErr(err.message || (err.errors ? Object.values(err.errors).flat().join("\n") : "บันทึกไม่สำเร็จ"));
      }
    } catch(e){ setUserErr("เชื่อมต่อไม่ได้"); }
    finally { setUserBusy(false); }
  }

  async function deleteUser(id, name) {
    if (!confirm(`ลบผู้ใช้ "${name}"?`)) return;
    try {
      const res = await apiFetch(`/api/users/${id}`, {method:"DELETE"});
      if (res.ok) {
        setUsers(p=>p.filter(u=>u.id!==id));
      } else {
        const err = await res.json().catch(()=>({}));
        alert(err.message || "ลบไม่สำเร็จ");
      }
    } catch(e){ alert("เชื่อมต่อไม่ได้"); }
  }

  // ─── Fetch Rooms ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!authUser) return;
    apiFetch(`/api/rooms`).then(r=>r.json()).then(setRooms).catch(console.error);
  }, [authUser?.id]);

  // ─── Fetch Bookings (lazy per month) ──────────────────────────────────────
  const fetchMonth = useCallback((y, m) => {
    const key = `${y}-${String(m+1).padStart(2,"0")}`;
    if (fetchedMths.current.has(key)) return;
    fetchedMths.current.add(key);
    apiFetch(`/api/bookings?month=${key}`)
      .then(r => r.json())
      .then(data => {
        const norm = data.map(b => ({
          id:        b.id,
          roomId:    b.room_id,
          guestName: b.guest?.name || "Unknown",
          phone:     b.guest?.phone || "",
          email:     b.guest?.email || "",
          checkIn:   b.check_in?.substring(0,10),   // ensure YYYY-MM-DD
          checkOut:  b.check_out?.substring(0,10),  // ensure YYYY-MM-DD
          guests:    b.num_guests,
          total:     b.total_amount,
          depositAmount: b.deposit_amount,
          notes:     b.notes || "",
          status:    b.status === "checked_in"  ? "confirmed"
                   : b.status === "checked_out" ? "checkedout"
                   : b.status,
        }));
        setBookings(prev => {
          const seen = new Set(prev.map(b=>b.id));
          return [...prev, ...norm.filter(b=>!seen.has(b.id))];
        });
      })
      .catch(()=>{ fetchedMths.current.delete(key); }); // retry on error
  }, []);

  // Initial fetch: today ±2 months — รอ login ก่อน
  useEffect(() => {
    if (!authUser) return;
    for (let i=-2; i<=2; i++) {
      let m=today.getMonth()+i, y=today.getFullYear();
      while(m<0){m+=12;y--;} while(m>11){m-=12;y++;}
      fetchMonth(y,m);
    }
  }, [authUser?.id]);

  // Scroll to today — รอ authUser พร้อม + calendar render เสร็จ
  useEffect(() => {
    if (!authUser) return;
    const t = setTimeout(() => {
      if (calRef.current) {
        const todayDI = di(todayStr);
        calRef.current.scrollLeft = Math.max(0, todayDI*CW);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [authUser?.id]);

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
      calRef.current.scrollLeft = Math.max(0, di(todayStr)*CW);
    }
  }

  function openDatePicker() {
    setPickerDate(today);
    setPickerYM({y:today.getFullYear(),m:today.getMonth()});
    setDatePickerOpen(true);
  }
  function jumpToDate(d) {
    fromNav.current = true;
    setYear(d.getFullYear()); setMonth(d.getMonth());
    setDatePickerOpen(false);
    setTimeout(()=>{
      if (calRef.current) {
        calRef.current.scrollLeft = Math.max(0, di(ymd(d))*CW);
      }
    }, 0);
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
      const res = await apiFetch(`/api/bookings`, {
        method:"POST",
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
    await apiFetch(`/api/bookings/${id}`,{method:"DELETE"});
    setBookings(p=>p.filter(b=>b.id!==id));
    setSelected(null);
  }

  async function updateStatus(id, status) {
    // อัปเดต local state ทันที
    setBookings(p=>p.map(b=>b.id===id?{...b,status}:b));
    setSelected(p=>p?{...p,status}:p);
    // map frontend status → backend status
    const apiStatus = status === "checkedout" ? "checked_out" : status;
    // บันทึกลง API
    try {
      await apiFetch(`/api/bookings/${id}/status`,{
        method:"PATCH",
        body:JSON.stringify({status: apiStatus}),
      });
    } catch(e){ console.error("Failed to update status", e); }
  }

  async function saveSelected() {
    if (!selected) return;
    setSaving(true);
    const apiStatus = selected.status === "checkedout" ? "checked_out" : selected.status;
    try {
      const res = await apiFetch(`/api/bookings/${selected.id}`, {
        method:"PUT",
        body:JSON.stringify({
          room_id:        parseInt(selected.roomId),
          check_in:       selected.checkIn,
          check_out:      selected.checkOut,
          num_guests:     parseInt(selected.guests)||1,
          total_amount:   parseFloat(selected.total)||0,
          deposit_amount: parseFloat(selected.depositAmount)||0,
          status:         apiStatus,
          notes:          selected.notes||null,
          guest: {
            name:  selected.guestName,
            phone: selected.phone||null,
            email: selected.email||null,
          },
        }),
      });
      if (res.ok) {
        const u = await res.json();
        const norm = {
          id:        u.id,
          roomId:    u.room_id,
          guestName: u.guest?.name || selected.guestName,
          phone:     u.guest?.phone || selected.phone || "",
          email:     u.guest?.email || selected.email || "",
          checkIn:   u.check_in?.substring(0,10),
          checkOut:  u.check_out?.substring(0,10),
          guests:    u.num_guests,
          total:     u.total_amount,
          depositAmount: u.deposit_amount,
          notes:     u.notes || "",
          status:    u.status === "checked_in"  ? "confirmed"
                   : u.status === "checked_out" ? "checkedout"
                   : u.status,
        };
        setBookings(p=>p.map(b=>b.id===norm.id?norm:b));
        setSelected(null);
      } else {
        const err = await res.json().catch(()=>({}));
        const msg = err.message || (err.errors ? Object.values(err.errors).flat().join("\n") : res.statusText);
        alert(`Save failed:\n${msg}`);
      }
    } catch(e){ alert("Connection error: "+e.message); }
    finally { setSaving(false); }
  }

  // ─── Visible day range ────────────────────────────────────────────────────
  const vw = window.innerWidth - SW;
  const firstDI = Math.max(0, Math.floor(scrollL/CW) - BUFFER);
  const lastDI  = Math.min(TOTAL_DAYS-1, Math.ceil((scrollL+vw)/CW) + BUFFER);

  const TOTAL_H = HDR + rooms.length * RH;
  const rangeLabel = `${MONTH_SHORT[month]} ${year}`;

  // ─── Render ───────────────────────────────────────────────────────────────

  // กำลังเช็ค session
  if (authLoading) {
    return (
      <div style={{height:"100vh",display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"'Segoe UI',Arial,sans-serif",color:"#888",fontSize:14}}>
        กำลังโหลด...
      </div>
    );
  }

  // ยังไม่ login → แสดงหน้า Login (รองรับขั้นตอน SMS OTP 2FA)
  if (!authUser) {
    const expMin = String(Math.floor(otpExpiresIn / 60)).padStart(2, "0");
    const expSec = String(otpExpiresIn % 60).padStart(2, "0");

    return (
      <div style={{height:"100vh",display:"flex",alignItems:"center",justifyContent:"center",background:"#f0f0f0",fontFamily:"'Segoe UI',Arial,sans-serif"}}>
        <div style={{background:"#fff",borderRadius:10,boxShadow:"0 4px 24px rgba(0,0,0,0.12)",width:360,maxWidth:"92vw",padding:"32px 28px"}}>
          <div style={{textAlign:"center",marginBottom:22}}>
            <div style={{width:54,height:54,borderRadius:"50%",background:"#2E9A2E",display:"inline-flex",alignItems:"center",justifyContent:"center",fontSize:26,marginBottom:10}}>
              {otpChallenge ? "🔐" : "🏨"}
            </div>
            <div style={{fontSize:20,fontWeight:800,color:"#222"}}>StayEase</div>
            <div style={{fontSize:12,color:"#888",marginTop:2}}>
              {otpChallenge ? "ยืนยันตัวตนด้วยรหัส OTP ทาง SMS" : "เข้าสู่ระบบเพื่อจัดการการจอง"}
            </div>
          </div>

          {!otpChallenge ? (
            <>
              <div style={{marginBottom:14}}>
                <div style={{fontSize:12,color:"#666",marginBottom:5,fontWeight:600}}>อีเมล</div>
                <input type="email" value={loginForm.email}
                  onChange={e=>setLoginForm(p=>({...p,email:e.target.value}))}
                  onKeyDown={e=>e.key==="Enter"&&doLogin()}
                  placeholder="you@example.com"
                  style={{width:"100%",padding:"10px 12px",border:"1px solid #d0d0d0",borderRadius:6,fontSize:14,outline:"none",boxSizing:"border-box"}}/>
              </div>
              <div style={{marginBottom:loginErr?10:18}}>
                <div style={{fontSize:12,color:"#666",marginBottom:5,fontWeight:600}}>รหัสผ่าน</div>
                <input type="password" value={loginForm.password}
                  onChange={e=>setLoginForm(p=>({...p,password:e.target.value}))}
                  onKeyDown={e=>e.key==="Enter"&&doLogin()}
                  placeholder="••••••••"
                  style={{width:"100%",padding:"10px 12px",border:"1px solid #d0d0d0",borderRadius:6,fontSize:14,outline:"none",boxSizing:"border-box"}}/>
              </div>
              {loginErr && (
                <div style={{background:"#fdecea",color:"#c0392b",fontSize:12,padding:"8px 12px",borderRadius:6,marginBottom:14}}>{loginErr}</div>
              )}
              <button onClick={doLogin} disabled={loginBusy}
                style={{width:"100%",padding:"11px",background:loginBusy?"#9bbf9b":"#2E9A2E",color:"#fff",border:"none",borderRadius:6,fontSize:15,fontWeight:700,cursor:loginBusy?"default":"pointer"}}>
                {loginBusy ? "กำลังเข้าสู่ระบบ..." : "เข้าสู่ระบบ"}
              </button>
            </>
          ) : (
            <>
              <div style={{background:"#f3faf3",border:"1px solid #c8e6c9",borderRadius:8,padding:"10px 12px",marginBottom:16,textAlign:"center"}}>
                <div style={{fontSize:12,color:"#555"}}>
                  ส่งรหัส OTP 6 หลักไปที่ <strong style={{color:"#222"}}>{otpChallenge.phone_masked}</strong>
                </div>
                <div style={{display:"flex",justifyContent:"center",alignItems:"center",gap:10,marginTop:6,fontSize:12}}>
                  <span style={{background:"#2E9A2E",color:"#fff",padding:"2px 10px",borderRadius:12,fontWeight:700,letterSpacing:0.5}}>
                    Ref: {otpChallenge.ref_code}
                  </span>
                  <span style={{color:otpExpiresIn>0?"#666":"#c0392b",fontWeight:600}}>
                    {otpExpiresIn > 0 ? `หมดอายุใน ${expMin}:${expSec}` : "รหัสหมดอายุแล้ว"}
                  </span>
                </div>
              </div>

              <div style={{marginBottom:12}}>
                <div style={{fontSize:12,color:"#666",marginBottom:5,fontWeight:600}}>รหัส OTP 6 หลัก</div>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  autoFocus
                  value={otpCode}
                  onChange={e=>setOtpCode(e.target.value.replace(/\D/g,"").slice(0,6))}
                  onKeyDown={e=>e.key==="Enter"&&doVerifyOtp()}
                  placeholder="000000"
                  style={{width:"100%",padding:"11px 12px",border:"1px solid #d0d0d0",borderRadius:6,fontSize:22,fontWeight:700,letterSpacing:8,textAlign:"center",fontFamily:"monospace",outline:"none",boxSizing:"border-box"}}
                />
              </div>

              <label style={{display:"flex",alignItems:"center",gap:8,fontSize:12,color:"#444",marginBottom:loginErr?10:16,cursor:"pointer",userSelect:"none"}}>
                <input
                  type="checkbox"
                  checked={trustDevice}
                  onChange={e=>setTrustDevice(e.target.checked)}
                  style={{accentColor:"#2E9A2E",width:15,height:15,cursor:"pointer"}}
                />
                <span>จำอุปกรณ์นี้ไว้ {otpChallenge.trusted_device_days || 30} วัน (ไม่ต้องรับ OTP ซ้ำ)</span>
              </label>

              {loginErr && (
                <div style={{background:"#fdecea",color:"#c0392b",fontSize:12,padding:"8px 12px",borderRadius:6,marginBottom:14}}>{loginErr}</div>
              )}

              <button onClick={doVerifyOtp} disabled={loginBusy || otpCode.length !== 6 || otpExpiresIn === 0}
                style={{width:"100%",padding:"11px",background:(loginBusy || otpCode.length !== 6 || otpExpiresIn === 0)?"#9bbf9b":"#2E9A2E",color:"#fff",border:"none",borderRadius:6,fontSize:15,fontWeight:700,cursor:(loginBusy || otpCode.length !== 6 || otpExpiresIn === 0)?"default":"pointer"}}>
                {loginBusy ? "กำลังตรวจสอบ..." : "ยืนยันรหัส OTP"}
              </button>

              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:14,fontSize:12}}>
                <button onClick={resetOtpFlow} disabled={loginBusy}
                  style={{background:"none",border:"none",color:"#666",cursor:"pointer",padding:0,fontSize:12}}>
                  ← กลับหน้าเข้าสู่ระบบ
                </button>
                <button onClick={doResendOtp} disabled={otpResendIn > 0 || otpResending || loginBusy}
                  style={{background:"none",border:"none",color:(otpResendIn > 0 || otpResending)?"#aaa":"#2E9A2E",cursor:(otpResendIn > 0 || otpResending)?"default":"pointer",padding:0,fontSize:12,fontWeight:700}}>
                  {otpResending ? "กำลังส่ง..." : (otpResendIn > 0 ? `ขอรหัสใหม่ (${otpResendIn} วิ)` : "ขอรหัส OTP ใหม่")}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  // login แล้ว → แสดงแอปปกติ
  return (
    <div style={{fontFamily:"'Segoe UI',Arial,sans-serif",height:"100vh",display:"flex",flexDirection:"column",background:"#f0f0f0",overflow:"hidden"}}>

      {/* ══ TOPBAR ════════════════════════════════════════════════ */}
      <div style={{background:"#2E9A2E",height:46,display:"flex",alignItems:"center",padding:"0 10px",gap:6,flexShrink:0}}>
        {["☰","🔍","↻","🏠"].map(ic=>(
          <button key={ic} style={{width:34,height:34,border:"none",background:"rgba(255,255,255,0.15)",borderRadius:4,cursor:"pointer",color:"#fff",fontSize:16}}>{ic}</button>
        ))}
        <div style={{flex:1}}/>
        <a href="/rooms" style={{color:"#c8e6c9",fontSize:12,marginRight:12,textDecoration:"none"}}>🛏 จัดการห้อง</a>
        {authUser.role==="admin" && (
          <button onClick={openUserModal} style={{color:"#c8e6c9",fontSize:12,marginRight:12,background:"none",border:"none",cursor:"pointer"}}>👥 ผู้ใช้</button>
        )}
        <span style={{color:"#fff",fontSize:12,marginRight:8}}>{authUser.name}{authUser.role==="admin"?" 👑":""}</span>
        <div title={authUser.email} style={{width:30,height:30,borderRadius:"50%",background:"rgba(0,0,0,0.2)",display:"flex",alignItems:"center",justifyContent:"center",color:"#fff",fontSize:13,fontWeight:700,marginRight:6}}>
          {(authUser.name||"?").charAt(0).toUpperCase()}
        </div>
        <button onClick={doLogout} title="ออกจากระบบ" style={{height:30,padding:"0 12px",border:"none",background:"rgba(255,255,255,0.15)",borderRadius:4,cursor:"pointer",color:"#fff",fontSize:12,fontWeight:600}}>ออก</button>
      </div>

      {/* ══ NAV BAR ═══════════════════════════════════════════════ */}
      <div style={{background:"#fff",borderBottom:"1px solid #ddd",display:"flex",alignItems:"center",gap:6,padding:"0 10px",height:42,flexShrink:0,flexWrap:"wrap"}}>
        <button onClick={prevMonth} style={NB}>‹</button>
        <span style={{fontSize:13,fontWeight:700,minWidth:100}}>{rangeLabel}</span>
        <button onClick={nextMonth} style={NB}>›</button>
        <button onClick={openDatePicker} title="เลือกวันที่"
          style={{padding:"3px 10px",borderRadius:4,border:"1px solid #bbb",background:"#fff",cursor:"pointer",fontSize:15}}>📆</button>
        <div style={{width:1,height:20,background:"#ddd",margin:"0 2px"}}/>
        {MONTH_SHORT.map((m,i)=>(
          <button key={m} onClick={()=>jumpToMonth(i)} style={{padding:"3px 9px",border:"none",borderRadius:3,cursor:"pointer",fontSize:13,fontWeight:month===i?700:400,background:month===i?"#2E9A2E":"transparent",color:month===i?"#fff":"#444"}}>{m}</button>
        ))}
        <div style={{flex:1}}/>
        {[["calendar","📅"],["list","📋"],["dashboard","📊"]].map(([v,l])=>(
          <button key={v} onClick={()=>setView(v)} style={{padding:"4px 10px",border:"none",borderRadius:4,cursor:"pointer",background:view===v?"#e8f5e9":"transparent",color:view===v?"#2E9A2E":"#666",fontSize:12,fontWeight:600}}>{l}</button>
        ))}
      </div>

      {/* ══ CALENDAR (Virtual Scroll) ════════════════════════════ */}
      {view==="calendar" && (
        <div style={{flex:"0 1 auto",display:"flex",overflow:"hidden",height:HDR+rooms.length*RH,maxHeight:"100%"}}>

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
                  padding:"0 10px",display:"flex",alignItems:"center",
                  boxSizing:"border-box",
                }}>
                  <div>
                    <div style={{fontWeight:700,fontSize:13,color:"#222"}}>{room.name}</div>
                    <div style={{display:"flex",gap:5,marginTop:1}}>
                      <span style={{fontSize:12,color:"#999"}}>🛏</span>
                      <span style={{fontSize:11,color:"#999"}}>👤 {room.capacity}</span>
                    </div>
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
            onMouseMove={e=>{
              if (!calRef.current) return;
              const rect = calRef.current.getBoundingClientRect();
              const x = e.clientX - rect.left + calRef.current.scrollLeft;
              const y2 = e.clientY - rect.top + calRef.current.scrollTop;
              if (y2 < HDR) { setHoverCell(null); return; }
              const dayI  = Math.floor(x/CW);
              const roomI = Math.floor((y2-HDR)/RH);
              if (dayI < 0 || roomI < 0 || roomI >= rooms.length) { setHoverCell(null); return; }
              setHoverCell(prev => prev?.dayI===dayI && prev?.roomI===roomI ? prev : {dayI, roomI});
            }}
            onMouseLeave={()=>setHoverCell(null)}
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

              {/* ── HOVER HIGHLIGHT ── */}
              {hoverCell && hoverCell.roomI >= 0 && hoverCell.roomI < rooms.length && (<>
                {/* แนวตั้ง */}
                <div style={{position:"absolute",left:hoverCell.dayI*CW,top:HDR,width:CW,height:rooms.length*RH,background:"rgba(46,154,46,0.10)",pointerEvents:"none",zIndex:6}}/>
                {/* แนวนอน */}
                <div style={{position:"absolute",left:0,top:HDR+hoverCell.roomI*RH,width:TOTAL_DAYS*CW,height:RH,background:"rgba(46,154,46,0.07)",pointerEvents:"none",zIndex:6}}/>
                {/* + sign เฉพาะช่องว่าง */}
                {!bookings.find(b=>
                  b.roomId===rooms[hoverCell.roomI]?.id &&
                  ymd(dateFromDI(hoverCell.dayI))>=b.checkIn &&
                  ymd(dateFromDI(hoverCell.dayI))<b.checkOut
                ) && (
                  <div style={{
                    position:"absolute",
                    left:hoverCell.dayI*CW + CW/2 - 11,
                    top:HDR + hoverCell.roomI*RH + RH/2 - 11,
                    width:22,height:22,borderRadius:"50%",
                    background:"#2E9A2E",color:"#fff",
                    display:"flex",alignItems:"center",justifyContent:"center",
                    fontSize:18,fontWeight:700,
                    pointerEvents:"none",zIndex:9,
                    boxShadow:"0 2px 6px rgba(0,0,0,0.2)",
                  }}>+</div>
                )}
              </>)}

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
                    {authUser?.role==="admin" && (
                      <button onClick={()=>deleteBooking(selected.id)} title="ลบ (admin)" style={{width:32,height:32,border:"1px solid #eee",background:"#fff",borderRadius:3,cursor:"pointer",color:"#e53935"}}>🗑</button>
                    )}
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
                        {[["From","checkIn"],["To","checkOut"]].map(([l,k])=>(
                          <div key={l}>
                            <div style={FL}>{l}</div>
                            <input type="date" value={selected[k]||""} onChange={e=>setSelected(p=>({...p,[k]:e.target.value}))} style={{width:"100%",padding:"7px 6px",border:"1px solid #d0d0d0",borderRadius:3,fontSize:12,outline:"none"}}/>
                          </div>
                        ))}
                      </div>
                      <div style={FL}>Number of nights</div>
                      <div style={{display:"flex",border:"1px solid #d0d0d0",borderRadius:3,overflow:"hidden",marginBottom:16}}>
                        <button onClick={()=>{if(nights>1&&selected.checkOut){const d=new Date(selected.checkOut);d.setDate(d.getDate()-1);setSelected(p=>({...p,checkOut:ymd(d)}));}}} style={SB}>−</button>
                        <span style={{flex:1,textAlign:"center",fontSize:14,display:"flex",alignItems:"center",justifyContent:"center"}}>{nights}</span>
                        <button onClick={()=>{if(selected.checkOut){const d=new Date(selected.checkOut);d.setDate(d.getDate()+1);setSelected(p=>({...p,checkOut:ymd(d)}));}}} style={{...SB,borderRight:"none",borderLeft:"1px solid #e0e0e0"}}>+</button>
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
                        <div>
                          <div style={FL}>Adults</div>
                          <div style={{display:"flex",border:"1px solid #d0d0d0",borderRadius:3,overflow:"hidden"}}>
                            <button onClick={()=>setSelected(p=>({...p,guests:Math.max(1,(parseInt(p.guests)||1)-1)}))} style={SB}>−</button>
                            <span style={{flex:1,textAlign:"center",fontSize:13,display:"flex",alignItems:"center",justifyContent:"center"}}>{selected.guests||1}</span>
                            <button onClick={()=>setSelected(p=>({...p,guests:(parseInt(p.guests)||1)+1}))} style={{...SB,borderRight:"none",borderLeft:"1px solid #e0e0e0"}}>+</button>
                          </div>
                        </div>
                        <div>
                          <div style={FL}>Children</div>
                          <div style={{display:"flex",border:"1px solid #d0d0d0",borderRadius:3,overflow:"hidden"}}>
                            <button style={SB}>−</button>
                            <span style={{flex:1,textAlign:"center",fontSize:13,display:"flex",alignItems:"center",justifyContent:"center"}}>0</span>
                            <button style={{...SB,borderRight:"none",borderLeft:"1px solid #e0e0e0"}}>+</button>
                          </div>
                        </div>
                      </div>
                      <div style={ST}>Room</div>
                      <div style={{display:"flex",border:"1px solid #d0d0d0",borderRadius:3,overflow:"hidden"}}>
                        <span style={{padding:"0 8px",display:"flex",alignItems:"center",fontSize:15}}>🛏</span>
                        <select value={selected.roomId||""} onChange={e=>setSelected(p=>({...p,roomId:parseInt(e.target.value)}))} style={{flex:1,padding:"8px 4px",border:"none",outline:"none",fontSize:13,background:"transparent"}}>
                          {rooms.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
                        </select>
                      </div>
                    </div>
                    <div>
                      <div style={ST}>Price</div>
                      {[["Final price","total"],["Down payment","depositAmount"]].map(([l,k])=>(
                        <div key={l} style={{marginBottom:12}}>
                          <div style={FL}>{l}</div>
                          <div style={{display:"flex",border:"1px solid #d0d0d0",borderRadius:3,overflow:"hidden"}}>
                            <input type="number" value={selected[k]??""} onChange={e=>setSelected(p=>({...p,[k]:e.target.value}))} placeholder="0.00" style={{flex:1,padding:"7px 8px",border:"none",outline:"none",fontSize:13,textAlign:"right"}}/>
                            <span style={{padding:"0 8px",fontSize:12,color:"#888",borderLeft:"1px solid #e0e0e0",display:"flex",alignItems:"center"}}>THB</span>
                          </div>
                        </div>
                      ))}
                      <div style={{marginBottom:12}}>
                        <div style={FL}>Price per day (room)</div>
                        <div style={{display:"flex",border:"1px solid #e8e8e8",borderRadius:3,overflow:"hidden",background:"#fafafa"}}>
                          <input type="number" value={room?.price_per_night||""} readOnly style={{flex:1,padding:"7px 8px",border:"none",outline:"none",fontSize:13,textAlign:"right",background:"transparent",color:"#888"}}/>
                          <span style={{padding:"0 8px",fontSize:12,color:"#888",borderLeft:"1px solid #e8e8e8",display:"flex",alignItems:"center"}}>THB</span>
                        </div>
                      </div>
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
                        <input value={selected.guestName||""} onChange={e=>setSelected(p=>({...p,guestName:e.target.value}))} style={{flex:1,padding:"8px 10px",border:"none",outline:"none",fontSize:13}}/>
                      </div>
                      <div style={FL}>Phone</div>
                      <div style={{display:"flex",border:"1px solid #d0d0d0",borderRadius:3,overflow:"hidden",marginBottom:16}}>
                        <input value={selected.phone||""} onChange={e=>setSelected(p=>({...p,phone:e.target.value}))} style={{flex:1,padding:"8px 10px",border:"none",outline:"none",fontSize:13}}/>
                        <button style={IFB}>📞</button><button style={IFB}>💬</button>
                      </div>
                      <div style={FL}>Email</div>
                      <div style={{display:"flex",border:"1px solid #d0d0d0",borderRadius:3,overflow:"hidden"}}>
                        <input value={selected.email||""} onChange={e=>setSelected(p=>({...p,email:e.target.value}))} style={{flex:1,padding:"8px 10px",border:"none",outline:"none",fontSize:13}}/>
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
                    <textarea rows={4} value={selected.notes||""} onChange={e=>setSelected(p=>({...p,notes:e.target.value}))} style={{width:"100%",padding:"8px 10px",border:"1px solid #d0d0d0",borderRadius:3,fontSize:13,outline:"none",resize:"vertical",boxSizing:"border-box",marginBottom:14,fontFamily:"inherit"}}/>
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

      {/* ══ MODAL: USER MANAGEMENT (admin) ════════════════════════ */}
      {userModal && (
        <div style={OV} onClick={()=>setUserModal(false)}>
          <div style={{background:"#fff",borderRadius:8,width:"92vw",maxWidth:760,maxHeight:"88vh",overflowY:"auto",boxShadow:"0 8px 40px rgba(0,0,0,0.22)",display:"flex",flexDirection:"column"}} onClick={e=>e.stopPropagation()}>
            {/* Header */}
            <div style={{padding:"16px 22px",borderBottom:"1px solid #e8e8e8",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div style={{fontWeight:700,fontSize:17}}>👥 จัดการผู้ใช้</div>
              <button onClick={()=>setUserModal(false)} style={{width:32,height:32,border:"1px solid #eee",background:"#fff",borderRadius:4,cursor:"pointer",fontSize:17,color:"#888"}}>✕</button>
            </div>

            <div style={{padding:"18px 22px"}}>
              {/* ── ฟอร์มเพิ่ม/แก้ไขผู้ใช้ ── */}
              <div style={{background:editId?"#f0f7f0":"#f8f8f8",borderRadius:8,padding:"14px 16px",marginBottom:18,border:editId?"1px solid #c8e6c9":"1px solid transparent"}}>
                <div style={{fontSize:13,fontWeight:700,color:"#444",marginBottom:10}}>
                  {editId ? `✏️ แก้ไขผู้ใช้: ${userForm.name}` : "+ เพิ่มผู้ใช้ใหม่"}
                </div>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:10}}>
                  <input value={userForm.name} onChange={e=>setUserForm(p=>({...p,name:e.target.value}))} placeholder="ชื่อ"
                    style={{padding:"8px 10px",border:"1px solid #d0d0d0",borderRadius:5,fontSize:13,outline:"none"}}/>
                  <input value={userForm.email} onChange={e=>setUserForm(p=>({...p,email:e.target.value}))} placeholder="อีเมล" type="email"
                    style={{padding:"8px 10px",border:"1px solid #d0d0d0",borderRadius:5,fontSize:13,outline:"none"}}/>
                  <input value={userForm.phone} onChange={e=>setUserForm(p=>({...p,phone:e.target.value}))} placeholder="เบอร์มือถือรับ OTP (เช่น 0812345678)" type="tel"
                    style={{padding:"8px 10px",border:"1px solid #d0d0d0",borderRadius:5,fontSize:13,outline:"none"}}/>
                  <select value={userForm.role} onChange={e=>setUserForm(p=>({...p,role:e.target.value}))}
                    style={{padding:"8px 10px",border:"1px solid #d0d0d0",borderRadius:5,fontSize:13,outline:"none",background:"#fff"}}>
                    <option value="staff">Staff</option>
                    <option value="admin">Admin</option>
                  </select>
                  <input value={userForm.password} onChange={e=>setUserForm(p=>({...p,password:e.target.value}))} placeholder={editId?"รหัสใหม่ (เว้นว่าง = ไม่เปลี่ยน)":"รหัสผ่าน (≥8 ตัว)"} type="password"
                    style={{gridColumn:"1 / -1",padding:"8px 10px",border:"1px solid #d0d0d0",borderRadius:5,fontSize:13,outline:"none"}}/>
                </div>
                {userErr && <div style={{color:"#c0392b",fontSize:12,marginBottom:8,whiteSpace:"pre-line"}}>{userErr}</div>}
                <div style={{display:"flex",gap:8}}>
                  <button onClick={editId?updateUser:createUser} disabled={userBusy}
                    style={{background:userBusy?"#9bbf9b":"#2E9A2E",color:"#fff",border:"none",borderRadius:5,padding:"8px 18px",cursor:userBusy?"default":"pointer",fontSize:13,fontWeight:700}}>
                    {userBusy?"กำลังบันทึก...":(editId?"💾 บันทึก":"สร้างผู้ใช้")}
                  </button>
                  {editId && (
                    <button onClick={resetUserForm} disabled={userBusy}
                      style={{background:"#fff",color:"#666",border:"1px solid #ccc",borderRadius:5,padding:"8px 18px",cursor:"pointer",fontSize:13,fontWeight:600}}>
                      ยกเลิก
                    </button>
                  )}
                </div>
              </div>

              {/* ── ตารางผู้ใช้ ── */}
              <table style={{width:"100%",borderCollapse:"collapse"}}>
                <thead>
                  <tr style={{borderBottom:"2px solid #eee"}}>
                    {["ชื่อ","อีเมล","เบอร์มือถือ","Role",""].map((h,i)=>(
                      <th key={i} style={{textAlign:"left",padding:"8px 6px",fontSize:11,color:"#999",fontWeight:600}}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {users.map(u=>(
                    <tr key={u.id} style={{borderBottom:"1px solid #f0f0f0"}}>
                      <td style={{padding:"10px 6px",fontSize:13,fontWeight:600}}>{u.name}{u.id===authUser.id&&<span style={{color:"#999",fontWeight:400}}> (คุณ)</span>}</td>
                      <td style={{padding:"10px 6px",fontSize:13,color:"#666"}}>{u.email}</td>
                      <td style={{padding:"10px 6px",fontSize:13,color:u.phone?"#333":"#bbb",whiteSpace:"nowrap"}}>
                        {u.phone ? (
                          <>
                            <span>{u.phone}</span>
                            {u.phone_verified_at && (
                              <span title="ยืนยันเบอร์ผ่าน OTP แล้ว" style={{marginLeft:6,background:"#e8f5e9",color:"#2E9A2E",padding:"1px 6px",borderRadius:8,fontSize:10,fontWeight:700}}>✓</span>
                            )}
                          </>
                        ) : "—"}
                      </td>
                      <td style={{padding:"10px 6px"}}>
                        <span style={{background:u.role==="admin"?"#e8f5e9":"#f0f0f0",color:u.role==="admin"?"#2E9A2E":"#777",padding:"2px 10px",borderRadius:10,fontSize:11,fontWeight:600}}>
                          {u.role==="admin"?"👑 Admin":"Staff"}
                        </span>
                      </td>
                      <td style={{padding:"10px 6px",textAlign:"right",whiteSpace:"nowrap"}}>
                        <button onClick={()=>startEdit(u)} title="แก้ไข"
                          style={{width:28,height:28,border:"1px solid #eee",background:"#fff",borderRadius:4,cursor:"pointer",color:"#2E9A2E",marginRight:4}}>✏️</button>
                        {u.id!==authUser.id && (
                          <button onClick={()=>deleteUser(u.id,u.name)} title="ลบ"
                            style={{width:28,height:28,border:"1px solid #eee",background:"#fff",borderRadius:4,cursor:"pointer",color:"#e53935"}}>🗑</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ══ FAB: ปุ่ม + เพิ่ม booking (ลอยขวาล่าง) ══════════════════════ */}
      {view==="calendar" && (
        <button onClick={()=>{setForm({roomId:rooms[0]?.id||1,checkIn:todayStr,checkOut:ymd(addDays(today,1)),guestName:"",phone:"",guests:1,status:"confirmed"});setAddModal(true);}}
          title="เพิ่มการจอง"
          style={{position:"fixed",bottom:24,right:24,width:56,height:56,borderRadius:"50%",background:"#2E9A2E",color:"#fff",border:"none",fontSize:30,fontWeight:300,lineHeight:1,boxShadow:"0 6px 16px rgba(46,154,46,0.4)",cursor:"pointer",zIndex:50,display:"flex",alignItems:"center",justifyContent:"center"}}>+</button>
      )}

      {/* ══ MODAL: DATE PICKER ════════════════════════════════════ */}
      {datePickerOpen && (() => {
        const ymOf = new Date(pickerYM.y, pickerYM.m, 1);
        const firstDow = ymOf.getDay(); // 0=Sun
        const daysInMo = new Date(pickerYM.y, pickerYM.m+1, 0).getDate();
        const pickerYmd = ymd(pickerDate);
        const DAYNAMES = ["SUN","MON","TUE","WED","THU","FRI","SAT"];
        const MONTHS_FULL = ["JANUARY","FEBRUARY","MARCH","APRIL","MAY","JUNE","JULY","AUGUST","SEPTEMBER","OCTOBER","NOVEMBER","DECEMBER"];
        const cells = [];
        for (let i=0;i<firstDow;i++) cells.push(null);
        for (let d=1;d<=daysInMo;d++) cells.push(d);
        const prevMo = () => setPickerYM(p => p.m===0 ? {y:p.y-1,m:11} : {y:p.y,m:p.m-1});
        const nextMo = () => setPickerYM(p => p.m===11 ? {y:p.y+1,m:0} : {y:p.y,m:p.m+1});
        return (
          <div style={OV} onClick={()=>setDatePickerOpen(false)}>
            <div style={{background:"#fff",borderRadius:8,width:340,maxWidth:"92vw",overflow:"hidden",boxShadow:"0 8px 40px rgba(0,0,0,0.25)"}} onClick={e=>e.stopPropagation()}>
              {/* ── Header สีเขียวเข้ม ── */}
              <div style={{background:"#2E9A2E",color:"#fff",padding:"24px 20px 28px",textAlign:"center"}}>
                <div style={{fontSize:13,fontWeight:600,letterSpacing:1,opacity:0.9}}>{DAYNAMES[pickerDate.getDay()]+"DAY"}</div>
                <div style={{fontSize:28,fontWeight:700,marginTop:14,letterSpacing:2}}>{MONTHS_FULL[pickerDate.getMonth()]}</div>
                <div style={{fontSize:88,fontWeight:700,lineHeight:1,margin:"4px 0"}}>{pickerDate.getDate()}</div>
                <div style={{fontSize:22,fontWeight:300,opacity:0.85}}>{pickerDate.getFullYear()}</div>
              </div>

              {/* ── Month navigation ── */}
              <div style={{padding:"14px 18px 6px",display:"flex",alignItems:"center",justifyContent:"space-between"}}>
                <button onClick={prevMo} style={{width:32,height:32,border:"none",background:"none",fontSize:18,cursor:"pointer",color:"#666"}}>‹</button>
                <div style={{fontSize:14,fontWeight:600,color:"#666"}}>
                  {MONTH_SHORT[pickerYM.m]} {pickerYM.y}
                </div>
                <button onClick={nextMo} style={{width:32,height:32,border:"none",background:"none",fontSize:18,cursor:"pointer",color:"#666"}}>›</button>
              </div>

              {/* ── Day names ── */}
              <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)",padding:"4px 12px"}}>
                {DAYNAMES.map(d=>(
                  <div key={d} style={{textAlign:"center",fontSize:11,color:"#999",fontWeight:600,padding:"6px 0"}}>{d}</div>
                ))}
              </div>

              {/* ── Day grid ── */}
              <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)",padding:"0 12px 12px"}}>
                {cells.map((d,i)=>{
                  if (d===null) return <div key={i}/>;
                  const cellDate = new Date(pickerYM.y, pickerYM.m, d);
                  const cellYmd = ymd(cellDate);
                  const isSel = cellYmd === pickerYmd;
                  const isToday = cellYmd === todayStr;
                  return (
                    <button key={i} onClick={()=>setPickerDate(cellDate)}
                      style={{
                        height:38,border:"none",borderRadius:"50%",cursor:"pointer",fontSize:14,
                        fontWeight:isSel?700:400,
                        background:isSel?"#2E9A2E":"transparent",
                        color:isSel?"#fff":(isToday?"#2E9A2E":"#333"),
                        margin:2,
                      }}>{d}</button>
                  );
                })}
              </div>

              {/* ── CANCEL / OK ── */}
              <div style={{borderTop:"1px solid #eee",padding:"10px 18px",display:"flex",justifyContent:"flex-end",gap:8}}>
                <button onClick={()=>setDatePickerOpen(false)}
                  style={{padding:"8px 18px",border:"none",background:"none",color:"#2E9A2E",fontSize:13,fontWeight:700,cursor:"pointer",borderRadius:4}}>CANCEL</button>
                <button onClick={()=>jumpToDate(pickerDate)}
                  style={{padding:"8px 22px",border:"none",background:"none",color:"#2E9A2E",fontSize:13,fontWeight:700,cursor:"pointer",borderRadius:4}}>OK</button>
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
