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
    .header-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; }
    .header-row h2 { font-size: 22px; font-weight: 700; }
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
    <a href="{{ route('rooms.create') }}" class="btn btn-primary">+ เพิ่มห้องใหม่</a>
  </div>

  <div class="card">
    @if($rooms->isEmpty())
      <div class="empty">ยังไม่มีห้องพัก กด "เพิ่มห้องใหม่" เพื่อเริ่มต้น</div>
    @else
    <table>
      <thead>
        <tr>
          <th>ชื่อห้อง</th>
          <th>ประเภท</th>
          <th>ความจุ</th>
          <th>ราคา/คืน</th>
          <th>Amenities</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        @foreach($rooms as $room)
        <tr>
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
              <a href="{{ route('rooms.edit', $room) }}" class="btn btn-edit">✏️ แก้ไข</a>
              <form method="POST" action="{{ route('rooms.destroy', $room) }}" onsubmit="return confirm('ลบห้องนี้?')">
                @csrf @method('DELETE')
                <button type="submit" class="btn btn-delete">🗑 ลบ</button>
              </form>
            </div>
          </td>
        </tr>
        @endforeach
      </tbody>
    </table>
    @endif
  </div>
</div>

</body>
</html>
