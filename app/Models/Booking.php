<?php
namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

class Booking extends Model {
    use SoftDeletes;

    protected $fillable = [
        'booking_ref', 'room_id', 'guest_id',
        'check_in', 'check_out', 'num_guests',
        'total_amount', 'deposit_amount',
        'status', 'source',
        'special_requests', 'notes', 'created_by'
    ];

    protected $casts = [
        'check_in'  => 'date',
        'check_out' => 'date',
    ];

    public function room()  { return $this->belongsTo(Room::class); }
    public function guest() { return $this->belongsTo(Guest::class); }

    public function scopeActive($q) {
        return $q->whereNotIn('status', ['cancelled', 'checked_out']);
    }

    public static function isRoomAvailable(int $roomId, string $checkIn, string $checkOut, ?int $excludeId = null): bool {
        return !static::query()
            ->active()
            ->where('room_id', $roomId)
            ->where('check_in', '<', $checkOut)
            ->where('check_out', '>', $checkIn)
            ->when($excludeId, fn($q) => $q->where('id', '!=', $excludeId))
            ->exists();
    }

    public static function generateRef(): string {
        $year   = now()->year;
        $lastId = static::whereYear('created_at', $year)->max('id') ?? 0;
        return sprintf('BK-%d-%04d', $year, $lastId + 1);
    }
}