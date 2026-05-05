<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{{ $room->id ? 'แก้ไขห้อง' : 'เพิ่มห้องใหม่' }} — StayEase</title>
  @viteReactRefresh
  @vite(['resources/js/app.jsx'])
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Segoe UI', sans-serif; background: #f4f6f9; color: #1e293b; }
    .topbar { background: #2E9A2E; color: #fff; padding: 0 24px; height: 56px; display: flex; align-items: center; justify-content: space-between; }
    .topbar h1 { font-size: 18px; font-weight: 700; }
    .topbar a { color: #fff; text-decoration: none; font-size: 14px; opacity: 0.85; }
    .container { max-width: 600px; margin: 32px auto; padding: 0 20px; }
    .card { background: #fff; border-radius: 12px; box-shadow: 0 1px 4px rgba(0,0,0,0.07); padding: 28px; }
    .card h2 { font-size: 20px; font-weight: 700; margin-bottom: 24px; }
    .form-group { margin-bottom: 18px; }
    label { display: block; font-size: 13px; font-weight: 600; color: #475569; margin-bottom: 6px; }
    input[type=text], input[type=number], select, textarea {
      width: 100%; padding: 10px 12px; border: 1.5px solid #e2e8f0; border-radius: 8px;
      font-size: 14px; outline: none; font-family: inherit; transition: border 0.15s;
    }
    input:focus, select:focus, textarea:focus { border-color: #2E9A2E; }
    .error { color: #dc2626; font-size: 12px; margin-top: 4px; }
    .amenities-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 6px; }
    .amenity-item { display: flex; align-items: center; gap: 6px; padding: 8px 10px; border: 1.5px solid #e2e8f0; border-radius: 8px; cursor: pointer; transition: all 0.15s; }
    .amenity-item:hover { border-color: #2E9A2E; background: #f0fdf4; }
    .amenity-item input { width: auto; margin: 0; }
    .amenity-item label { margin: 0; font-weight: 400; cursor: pointer; }
    .btn-row { display: flex; gap: 10px; margin-top: 24px; }
    .btn { padding: 10px 22px; border-radius: 8px; font-size: 14px; font-weight: 600; cursor: pointer; border: none; text-decoration: none; transition: opacity 0.15s; }
    .btn:hover { opacity: 0.88; }
    .btn-primary { background: #2E9A2E; color: #fff; }
    .btn-secondary { background: #f1f5f9; color: #475569; }
  </style>
</head>
<body>

<div class="topbar">
  <h1>🏨 StayEase</h1>
  <div style="display:flex;gap:20px;align-items:center;">
    <a href="/">📅 Calendar</a>
    <a href="/rooms">🛏 ห้องพัก</a>
  </div>
</div>

<div class="container">
  <div class="card">
    <h2>{{ $room->id ? '✏️ แก้ไขห้อง' : '➕ เพิ่มห้องใหม่' }}</h2>

    <form method="POST" action="{{ $room->id ? route('rooms.update', $room) : route('rooms.store') }}">
      @csrf
      @if($room->id) @method('PUT') @endif

      <div class="form-group">
        <label>ชื่อห้อง</label>
        <input type="text" name="name" value="{{ old('name', $room->name) }}" placeholder="เช่น WH1, 101, Suite A">
        @error('name')<div class="error">{{ $message }}</div>@enderror
      </div>

      <div class="form-group">
        <label>ประเภทห้อง</label>
        <select name="type">
          @foreach(['Standard','Deluxe','Suite'] as $type)
            <option value="{{ $type }}" {{ old('type', $room->type) === $type ? 'selected' : '' }}>{{ $type }}</option>
          @endforeach
        </select>
        @error('type')<div class="error">{{ $message }}</div>@enderror
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;">
        <div class="form-group">
          <label>ความจุ (คน)</label>
          <input type="number" name="capacity" value="{{ old('capacity', $room->capacity ?? 2) }}" min="1" max="20">
          @error('capacity')<div class="error">{{ $message }}</div>@enderror
        </div>
        <div class="form-group">
          <label>ราคา/คืน (฿)</label>
          <input type="number" name="price_per_night" value="{{ old('price_per_night', $room->price_per_night) }}" min="0" step="50">
          @error('price_per_night')<div class="error">{{ $message }}</div>@enderror
        </div>
      </div>

      <div class="form-group">
        <label>คำอธิบาย</label>
        <textarea name="description" rows="3" placeholder="รายละเอียดห้องพัก...">{{ old('description', $room->description) }}</textarea>
      </div>

      <div class="form-group">
        <label>Amenities</label>
        <div class="amenities-grid">
          @foreach(['WiFi','AC','TV','ตู้เย็น','เครื่องทำน้ำอุ่น','ที่จอดรถ','อ่างอาบน้ำ','วิวสระน้ำ','วิวทะเล'] as $amenity)
            <label class="amenity-item">
              <input type="checkbox" name="amenities[]" value="{{ $amenity }}"
                {{ in_array($amenity, old('amenities', $room->amenities ?? [])) ? 'checked' : '' }}>
              <span>{{ $amenity }}</span>
            </label>
          @endforeach
        </div>
      </div>

      <div class="btn-row">
        <button type="submit" class="btn btn-primary">💾 บันทึก</button>
        <a href="{{ route('rooms.index') }}" class="btn btn-secondary">ยกเลิก</a>
      </div>
    </form>
  </div>
</div>

</body>
</html>
