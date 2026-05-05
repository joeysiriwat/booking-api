<?php
namespace App\Http\Controllers;

use App\Models\Room;
use Illuminate\Http\Request;

class RoomController extends Controller
{
    public function index() {
        return response()->json(Room::where('is_active', true)->get());
    }

    public function store(Request $request) {
        $data = $request->validate([
            'name'           => 'required|string',
            'type'           => 'required|in:Standard,Deluxe,Suite',
            'capacity'       => 'required|integer|min:1',
            'price_per_night'=> 'required|numeric|min:0',
            'description'    => 'nullable|string',
            'amenities'      => 'nullable|array',
        ]);
        return response()->json(Room::create($data), 201);
    }

    public function show(Room $room) {
        return response()->json($room);
    }

    public function update(Request $request, Room $room) {
        $room->update($request->all());
        return response()->json($room);
    }

    public function destroy(Room $room) {
        $room->update(['is_active' => false]);
        return response()->json(['message' => 'Room deactivated']);
    }
}