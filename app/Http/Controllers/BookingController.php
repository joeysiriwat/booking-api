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
        // calendar ต้องเห็น booking ทุก status ที่ยังไม่ถูกยกเลิก
        // (ไม่ใช้ active() เพราะมันกรอง checked_out ออกด้วย ซึ่งคือประวัติแขกที่เคยพักจริง)
        $query = Booking::with(['room', 'guest'])->where('status', '!=', 'cancelled');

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
            'status'           => 'nullable|in:pending,confirmed,checked_in,checked_out,cancelled',
            'source'           => 'nullable|string',
            'special_requests' => 'nullable|string',
        ]);

        if (!Booking::isRoomAvailable($data['room_id'], $data['check_in'], $data['check_out'])) {
            return response()->json(['message' => 'ห้องนี้ไม่ว่างในช่วงวันที่เลือก'], 409);
        }

        return DB::transaction(function () use ($data) {
            // ── Smart Guest creation ──
            // ถ้ามี phone → match by phone (กันสร้าง guest ซ้ำ)
            // ถ้าไม่มี phone → สร้างใหม่เสมอ (กันไป match guest อื่นที่ phone=null)
            $guestData = $data['guest'];
            if (!empty($guestData['phone'])) {
                $guest = Guest::firstOrCreate(
                    ['phone' => $guestData['phone']],
                    $guestData
                );
            } else {
                $guest = Guest::create($guestData);
            }

            $room   = Room::findOrFail($data['room_id']);
            $nights = now()->parse($data['check_in'])->diffInDays($data['check_out']);
            $total  = $nights * $room->price_per_night;

            $booking = Booking::create([
                'booking_ref'      => $this->generateBookingRef(),
                'room_id'          => $data['room_id'],
                'guest_id'         => $guest->id,
                'check_in'         => $data['check_in'],
                'check_out'        => $data['check_out'],
                'num_guests'       => $data['num_guests'],
                'total_amount'     => $total,
                'status'           => $data['status'] ?? 'confirmed',
                'source'           => $data['source'] ?? 'direct',
                'special_requests' => $data['special_requests'] ?? null,
            ]);

            return response()->json($booking->load('room', 'guest'), 201);
        });
    }

    /**
     * Generate unique booking_ref — รองรับกรณี import มาแล้ว ref ไม่ตรงกับ id
     * รูปแบบ: BK-YYYY-NNNNN (เช่น BK-2026-10530)
     * ใช้ withTrashed() เพื่อรวม soft-deleted records (กัน duplicate กับ ref ที่ลบไปแล้ว)
     */
    private function generateBookingRef(): string
    {
        $year   = now()->year;
        $prefix = "BK-{$year}-";

        // หาเลขสูงสุดของ booking_ref ปีนี้ (รวม soft-deleted)
        $lastNum = (int) Booking::withTrashed()
            ->where('booking_ref', 'like', "{$prefix}%")
            ->selectRaw("MAX(CAST(SUBSTRING_INDEX(booking_ref, '-', -1) AS UNSIGNED)) as max_num")
            ->value('max_num');

        // Loop หา slot ว่าง (รวม soft-deleted ด้วย)
        $candidate = $lastNum + 1;
        while (Booking::withTrashed()
            ->where('booking_ref', sprintf('%s%05d', $prefix, $candidate))
            ->exists()
        ) {
            $candidate++;
        }

        return sprintf('%s%05d', $prefix, $candidate);
    }

    public function show(Booking $booking) {
        return response()->json($booking->load('room', 'guest'));
    }

    /**
     * PUT /api/bookings/{booking}
     * Full update — รองรับการแก้ไขทุกฟิลด์ + guest data + ตรวจ overbooking
     */
    public function update(Request $request, Booking $booking) {
        $data = $request->validate([
            'room_id'         => 'sometimes|exists:rooms,id',
            'check_in'        => 'sometimes|date',
            'check_out'       => 'sometimes|date|after:check_in',
            'num_guests'      => 'sometimes|integer|min:1',
            'total_amount'    => 'sometimes|nullable|numeric|min:0',
            'deposit_amount'  => 'sometimes|nullable|numeric|min:0',
            'status'          => 'sometimes|in:pending,confirmed,checked_in,checked_out,cancelled',
            'notes'           => 'sometimes|nullable|string',
            'special_requests'=> 'sometimes|nullable|string',
            'source'          => 'sometimes|nullable|string',
            'guest'           => 'sometimes|array',
            'guest.name'      => 'sometimes|string|max:100',
            'guest.phone'     => 'sometimes|nullable|string|max:50',
            'guest.email'     => 'sometimes|nullable|email|max:100',
        ]);

        return DB::transaction(function () use ($data, $booking) {
            // ── 1) ตรวจ overbooking เฉพาะเมื่อ date หรือ room เปลี่ยนจริง ──
            $newCheckIn  = $data['check_in']  ?? $booking->check_in->format('Y-m-d');
            $newCheckOut = $data['check_out'] ?? $booking->check_out->format('Y-m-d');
            $newRoomId   = $data['room_id']   ?? $booking->room_id;

            // เทียบค่าจริง (ไม่ใช่แค่ isset) — กันกรณี frontend ส่งค่าเดิมมาทุกครั้ง
            $dateChanged = ($newCheckIn  !== $booking->check_in->format('Y-m-d'))
                        || ($newCheckOut !== $booking->check_out->format('Y-m-d'))
                        || ((int)$newRoomId !== (int)$booking->room_id);

            if ($dateChanged) {
                $conflict = Booking::query()
                    ->where('id', '!=', $booking->id)
                    ->whereNotIn('status', ['cancelled'])
                    ->where('room_id', $newRoomId)
                    ->where('check_in',  '<', $newCheckOut)
                    ->where('check_out', '>', $newCheckIn)
                    ->lockForUpdate()
                    ->exists();
                if ($conflict) {
                    return response()->json(['message' => 'ห้องนี้ไม่ว่างในช่วงวันที่เลือก'], 409);
                }
            }

            // ── 2) อัปเดต Guest (ถ้ามีส่งมา) ──
            if (isset($data['guest']) && $booking->guest_id) {
                $guest = Guest::find($booking->guest_id);
                if ($guest) {
                    $guestData = array_filter([
                        'name'  => $data['guest']['name']  ?? null,
                        'phone' => $data['guest']['phone'] ?? null,
                        'email' => $data['guest']['email'] ?? null,
                    ], fn($v) => $v !== null);
                    if (!empty($guestData)) $guest->update($guestData);
                }
            }

            // ── 3) อัปเดต Booking ──
            $bookingData = collect($data)->except('guest')->toArray();
            if (!empty($bookingData)) $booking->update($bookingData);

            return response()->json($booking->fresh()->load(['room', 'guest']));
        });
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

    public function updateStatus(Booking $booking, Request $request) {
        $request->validate(['status' => 'required|in:pending,confirmed,checked_in,checked_out,cancelled']);
        $booking->update(['status' => $request->status]);
        return response()->json($booking);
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