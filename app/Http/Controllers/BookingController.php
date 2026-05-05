<?php
namespace App\Http\Controllers;

use App\Models\Booking;
use App\Models\Guest;
use App\Models\Room;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class BookingController extends Controller
{
    public function index(Request $request) {
        $query = Booking::with(['room', 'guest'])->active();

        if ($request->has('month')) {
            [$year, $month] = explode('-', $request->month);
            $query->where(function($q) use ($year, $month) {
                $q->whereYear('check_in', $year)->whereMonth('check_in', '<=', $month)
                  ->orWhereYear('check_out', $year)->whereMonth('check_out', '>=', $month);
            });
        }

        if ($request->has('status')) {
            $query->where('status', $request->status);
        }

        return response()->json($query->get());
    }

    public function store(Request $request) {
        $data = $request->validate([
            'room_id'          => 'required|exists:rooms,id',
            'guest.name'       => 'required|string|max:100',
            'guest.phone'      => 'nullable|string|max:20',
            'guest.email'      => 'nullable|email',
            'check_in'         => 'required|date',
            'check_out'        => 'required|date|after:check_in',
            'num_guests'       => 'required|integer|min:1',
            'source'           => 'nullable|string',
            'special_requests' => 'nullable|string',
        ]);

        if (!Booking::isRoomAvailable($data['room_id'], $data['check_in'], $data['check_out'])) {
            return response()->json(['message' => 'ห้องนี้ไม่ว่างในช่วงวันที่เลือก'], 409);
        }

        return DB::transaction(function () use ($data) {
            $guest = Guest::firstOrCreate(
                ['phone' => $data['guest']['phone'] ?? null],
                $data['guest']
            );

            $room   = Room::findOrFail($data['room_id']);
            $nights = now()->parse($data['check_in'])->diffInDays($data['check_out']);
            $total  = $nights * $room->price_per_night;

            $booking = Booking::create([
                'booking_ref'      => Booking::generateRef(),
                'room_id'          => $data['room_id'],
                'guest_id'         => $guest->id,
                'check_in'         => $data['check_in'],
                'check_out'        => $data['check_out'],
                'num_guests'       => $data['num_guests'],
                'total_amount'     => $total,
                'status'           => 'confirmed',
                'source'           => $data['source'] ?? 'direct',
                'special_requests' => $data['special_requests'] ?? null,
            ]);

            return response()->json($booking->load('room', 'guest'), 201);
        });
    }

    public function show(Booking $booking) {
        return response()->json($booking->load('room', 'guest'));
    }

    public function update(Request $request, Booking $booking) {
        $request->validate([
            'status' => 'sometimes|in:pending,confirmed,checked_in,checked_out,cancelled',
        ]);
        $booking->update($request->all());
        return response()->json($booking);
    }

    public function destroy(Booking $booking) {
        $booking->delete();
        return response()->json(['message' => 'Booking cancelled'], 200);
    }

    public function dashboard() {
        $today = now()->toDateString();
        return response()->json([
            'occupied'      => Booking::where('status', 'checked_in')->count(),
            'arriving'      => Booking::where('check_in', $today)->active()->count(),
            'departing'     => Booking::where('check_out', $today)->active()->count(),
            'revenue_month' => Booking::whereMonth('created_at', now()->month)
                                      ->whereNotIn('status', ['cancelled','pending'])
                                      ->sum('total_amount'),
            'total_rooms'   => Room::where('is_active', true)->count(),
        ]);
    }

    public function availability(Request $request) {
        $request->validate([
            'check_in'  => 'required|date',
            'check_out' => 'required|date|after:check_in',
        ]);

        $occupiedIds = Booking::active()
            ->where('check_in', '<', $request->check_out)
            ->where('check_out', '>', $request->check_in)
            ->pluck('room_id');

        return response()->json(
            Room::whereNotIn('id', $occupiedIds)->where('is_active', true)->get()
        );
    }
}