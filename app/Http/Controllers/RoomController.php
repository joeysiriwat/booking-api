<?php

namespace App\Http\Controllers;

use App\Models\Room;
use Illuminate\Http\Request;

class RoomController extends Controller
{
    /**
     * GET /api/rooms — รายการห้อง (เรียงตาม sort_order)
     */
    public function index()
    {
        return response()->json(
            Room::where('is_active', true)
                ->orderBy('sort_order')
                ->orderBy('name')
                ->get()
        );
    }

    /**
     * POST /api/rooms
     */
    public function store(Request $request)
    {
        $data = $request->validate([
            'name'            => 'required|string',
            'type'            => 'required|in:Standard,Deluxe,Suite',
            'capacity'        => 'required|integer|min:1',
            'price_per_night' => 'required|numeric|min:0',
            'description'     => 'nullable|string',
            'amenities'       => 'nullable|array',
        ]);

        // ห้องใหม่ → ต่อท้ายลำดับ
        $data['sort_order'] = (int) (Room::max('sort_order') ?? 0) + 10;

        return response()->json(Room::create($data), 201);
    }

    public function show(Room $room)
    {
        return response()->json($room);
    }

    public function update(Request $request, Room $room)
    {
        $room->update($request->all());
        return response()->json($room);
    }

    public function destroy(Room $room)
    {
        $room->update(['is_active' => false]);
        return response()->json(['message' => 'Room deactivated']);
    }

    /**
     * POST /api/rooms/reorder — บันทึกลำดับห้องใหม่ (admin only)
     * Body: { "order": [id1, id2, id3, ...] }
     */
    public function reorder(Request $request)
    {
        $data = $request->validate([
            'order'   => 'required|array|min:1',
            'order.*' => 'required|integer|exists:rooms,id',
        ]);

        foreach ($data['order'] as $index => $roomId) {
            Room::where('id', $roomId)->update([
                'sort_order' => ($index + 1) * 10,
            ]);
        }

        return response()->json([
            'message' => 'บันทึกลำดับแล้ว',
            'count'   => count($data['order']),
        ]);
    }
}
