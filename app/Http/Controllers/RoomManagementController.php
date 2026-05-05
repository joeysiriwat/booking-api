<?php

namespace App\Http\Controllers;

use App\Models\Room;
use Illuminate\Http\Request;

class RoomManagementController extends Controller
{
    // รายการห้องทั้งหมด
    public function index()
    {
        $rooms = Room::where('is_active', true)->orderBy('name')->get();
        return view('rooms.index', compact('rooms'));
    }

    // หน้าสร้างห้องใหม่
    public function create()
    {
        return view('rooms.form', ['room' => new Room()]);
    }

    // บันทึกห้องใหม่
    public function store(Request $request)
    {
        $data = $request->validate([
            'name'            => 'required|string|max:100',
            'type'            => 'required|in:Standard,Deluxe,Suite',
            'capacity'        => 'required|integer|min:1|max:20',
            'price_per_night' => 'required|numeric|min:0',
            'description'     => 'nullable|string',
            'amenities'       => 'nullable|array',
        ]);

        $data['amenities'] = $request->amenities ?? [];
        $data['is_active']  = true;

        Room::create($data);
        return redirect()->route('rooms.index')->with('success', 'เพิ่มห้องสำเร็จ');
    }

    // หน้าแก้ไขห้อง
    public function edit(Room $room)
    {
        return view('rooms.form', compact('room'));
    }

    // บันทึกการแก้ไข
    public function update(Request $request, Room $room)
    {
        $data = $request->validate([
            'name'            => 'required|string|max:100',
            'type'            => 'required|in:Standard,Deluxe,Suite',
            'capacity'        => 'required|integer|min:1|max:20',
            'price_per_night' => 'required|numeric|min:0',
            'description'     => 'nullable|string',
            'amenities'       => 'nullable|array',
        ]);

        $data['amenities'] = $request->amenities ?? [];
        $room->update($data);

        return redirect()->route('rooms.index')->with('success', 'แก้ไขห้องสำเร็จ');
    }

    // ลบห้อง (soft delete)
    public function destroy(Room $room)
    {
        $room->update(['is_active' => false]);
        return redirect()->route('rooms.index')->with('success', 'ลบห้องสำเร็จ');
    }
}
