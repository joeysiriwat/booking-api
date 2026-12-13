<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>จัดการห้องพัก — StayEase</title>
  @viteReactRefresh
  @vite(['resources/js/app.jsx'])
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Segoe UI', sans-serif; background: #f4f6f9; color: #1e293b; }
    .topbar { background: #2E9A2E; color: #fff; padding: 0 24px; height: 56px; display: flex; align-items: center; justify-content: space-between; }
    .topbar h1 { font-size: 18px; font-weight: 700; }
    .topbar a { color: #fff; text-decoration: none; font-size: 14px; opacity: 0.85; }
    .topbar a:hover { opacity: 1; }
    .container { max-width: 960px; margin: 32px auto; padding: 0 20px; }
    .header-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
    .header-row h2 { font-size: 22px; font-weight: 700; }
    .info-tip { background: #eff6ff; border: 1px solid #bfdbfe; color: #1e40af; padding: 10px 14px; border-radius: 8px; margin-bottom: 20px; font-size: 13px; display: flex; align-items: center; gap: 8px; }
    .btn { display: inline-flex; align-items: center; gap: 6px; padding: 9px 18px; border-radius: 6px; font-size: 14px; font-weight: 600; cursor: pointer; border: none; text-decoration: none; transition: opacity 0.15s; }
    .btn:hover { opacity: 0.88; }
    .btn-primary { background: #2E9A2E; color: #fff; }
    .btn-edit { background: #f1f5f9; color: #334155; font-size: 13px; padding: 6px 14px; }
    .btn-delete { background: #fff0f0; color: #dc2626; font-size: 13px; padding: 6px 14px; }
    .alert { padding: 12px 16px; border-radius: 8px; margin-bottom: 20px; font-size: 14px; }
    .alert-success { background: #f0fdf4; border: 1px solid #bbf7d0; color: #166534; }
    .card { background: #fff; border-radius: 12px; box-shadow: 0 1px 4px rgba(0,0,0,0.07); overflow: hidden; }
    table { width: 100%; border-collapse: collapse; }
    th { background: #f8fafc; padding: 12px 16px; text-align: left; font-size: 12px; font-weight: 600; color: #94a3b8; letter-spacing: 0.4px; border-bottom: 1px solid #f1f5f9; }
    td { padding: 14px 16px; border-bottom: 1px solid #f8fafc; font-size: 14px; vertical-align: middle; }
    tr:last-child td { border-bottom: none; }
    tr:hover td { background: #fafbff; }
    .badge { display: inline-block; padding: 3px 10px; border-radius: 20px; font-size: 12px; font-weight: 600; }
    .badge-standard { background: #dbeafe; color: #1e40af; }
    .badge-deluxe   { background: #d1fae5; color: #065f46; }
    .badge-suite    { background: #fef3c7; color: #92400e; }
    .amenity-tag { display: inline-block; background: #f1f5f9; color: #475569; font-size: 11px; padding: 2px 8px; border-radius: 4px; margin: 2px; }
    .actions { display: flex; gap: 6px; }
    .empty { text-align: center; padding: 48px; color: #94a3b8; }

    /* ── Drag & Drop styles ── */
    .drag-col { width: 44px; text-align: center; padding: 14px 4px; }
    .drag-handle {
      cursor: grab;
      color: #cbd5e1;
      font-size: 20px;
      padding: 4px 8px;
      user-select: none;
      -webkit-user-select: none;
      touch-action: none;
      display: inline-block;
      line-height: 1;
    }
    .drag-handle:hover { color: #475569; }
    .drag-handle:active { cursor: grabbing; }
    tr.sortable-ghost { opacity: 0.35; background: #f0fdf4 !important; }
    tr.sortable-ghost td { background: #f0fdf4 !important; }
    tr.sortable-chosen { background: #fefce8 !important; }
    tr.sortable-drag { box-shadow: 0 8px 24px rgba(0,0,0,0.18); background: #fff !important; }

    /* ── Toast ── */
    .toast {
      position: fixed; bottom: 24px; right: 24px;
      background: #1e293b; color: #fff; padding: 12px 20px;
      border-radius: 8px; font-size: 14px; font-weight: 500;
      box-shadow: 0 8px 24px rgba(0,0,0,0.18);
      opacity: 0; transform: translateY(10px);
      transition: opacity 0.25s, transform 0.25s;
      z-index: 9999; pointer-events: none;
    }
    .toast.show { opacity: 1; transform: translateY(0); }
    .toast.error { background: #dc2626; }
  </style>
</head>
<body>

<div class="topbar">
  <h1>🏨 StayEase</h1>
  <div style="display:flex;gap:20px;align-items:center;">
    <a href="/">📅 Calendar</a>
    <a href="/rooms" style="opacity:1;font-weight:700;">🛏 ห้องพัก</a>
  </div>
</div>

<div class="container">
  @if(session('success'))
    <div class="alert alert-success">✅ {{ session('success') }}</div>
  @endif

  <div class="header-row">
    <h2>จัดการห้องพัก</h2>
    @if(auth()->user()?->role === 'admin')
      <a href="{{ route('rooms.create') }}" class="btn btn-primary">+ เพิ่มห้องใหม่</a>
    @endif
  </div>

  @if(!$rooms->isEmpty() && auth()->user()?->role === 'admin')
    <div class="info-tip">
      <span>💡</span>
      <span>ลากปุ่ม <strong style="font-size:16px;">☰</strong> เพื่อเรียงลำดับห้องใหม่ — ลำดับนี้จะแสดงในหน้า Calendar</span>
    </div>
  @endif

  <div class="card">
    @if($rooms->isEmpty())
      <div class="empty">ยังไม่มีห้องพัก กด "เพิ่มห้องใหม่" เพื่อเริ่มต้น</div>
    @else
    <table>
      <thead>
        <tr>
          @if(auth()->user()?->role === 'admin')<th class="drag-col"></th>@endif
          <th>ชื่อห้อง</th>
          <th>ประเภท</th>
          <th>ความจุ</th>
          <th>ราคา/คืน</th>
          <th>Amenities</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody id="roomTableBody">
        @foreach($rooms as $room)
        <tr data-id="{{ $room->id }}">
          @if(auth()->user()?->role === 'admin')
            <td class="drag-col"><span class="drag-handle" title="ลากเพื่อเรียงใหม่">☰</span></td>
          @endif
          <td><strong>{{ $room->name }}</strong></td>
          <td>
            <span class="badge badge-{{ strtolower($room->type) }}">{{ $room->type }}</span>
          </td>
          <td>👤 {{ $room->capacity }} คน</td>
          <td>฿{{ number_format($room->price_per_night) }}</td>
          <td>
            @foreach($room->amenities ?? [] as $a)
              <span class="amenity-tag">{{ $a }}</span>
            @endforeach
          </td>
          <td>
            <div class="actions">
              @if(auth()->user()?->role === 'admin')
                <a href="{{ route('rooms.edit', $room) }}" class="btn btn-edit">✏️ แก้ไข</a>
                <form method="POST" action="{{ route('rooms.destroy', $room) }}" onsubmit="return confirm('ลบห้องนี้?')">
                  @csrf @method('DELETE')
                  <button type="submit" class="btn btn-delete">🗑 ลบ</button>
                </form>
              @else
                <span style="color:#94a3b8;font-size:12px;">— อ่านอย่างเดียว —</span>
              @endif
            </div>
          </td>
        </tr>
        @endforeach
      </tbody>
    </table>
    @endif
  </div>
</div>

{{-- ─── SortableJS: เฉพาะ admin เท่านั้น ─────────────────── --}}
@if(auth()->user()?->role === 'admin')
<script src="https://cdn.jsdelivr.net/npm/sortablejs@1.15.2/Sortable.min.js"></script>
<script>
(function(){
  const tbody = document.getElementById('roomTableBody');
  if (!tbody || typeof Sortable === 'undefined') return;

  function getCookie(name) {
    const m = document.cookie.match(new RegExp('(^|;\\s*)' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[2]) : null;
  }

  function toast(msg, isError) {
    const t = document.createElement('div');
    t.className = 'toast' + (isError ? ' error' : '');
    t.textContent = msg;
    document.body.appendChild(t);
    requestAnimationFrame(() => t.classList.add('show'));
    setTimeout(() => {
      t.classList.remove('show');
      setTimeout(() => t.remove(), 300);
    }, 2500);
  }

  let csrfReady = false;
  async function ensureCsrf() {
    if (csrfReady) return;
    await fetch('/sanctum/csrf-cookie', { credentials: 'include' });
    csrfReady = true;
  }

  async function saveOrder() {
    const order = Array.from(tbody.querySelectorAll('tr'))
      .map(tr => parseInt(tr.dataset.id, 10))
      .filter(Boolean);
    if (!order.length) return;

    try {
      await ensureCsrf();
      const res = await fetch('/api/rooms/reorder', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'X-XSRF-TOKEN': getCookie('XSRF-TOKEN') || '',
        },
        body: JSON.stringify({ order }),
      });
      if (res.ok) {
        toast('✅ บันทึกลำดับแล้ว');
      } else if (res.status === 401) {
        toast('❌ กรุณา login ที่หน้า Calendar ก่อน', true);
      } else if (res.status === 403) {
        toast('❌ เฉพาะ Admin เท่านั้นที่เรียงห้องได้', true);
      } else {
        const err = await res.json().catch(()=>({}));
        toast('❌ ' + (err.message || 'บันทึกไม่สำเร็จ'), true);
      }
    } catch (e) {
      toast('❌ เชื่อมต่อไม่ได้', true);
    }
  }

  Sortable.create(tbody, {
    handle: '.drag-handle',
    animation: 150,
    ghostClass: 'sortable-ghost',
    chosenClass: 'sortable-chosen',
    dragClass: 'sortable-drag',
    onEnd: saveOrder,
  });
})();
</script>
@endif

</body>
</html>
