<?php
namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Room extends Model {
    protected $fillable = [
        'name', 'type', 'capacity', 
        'price_per_night', 'description', 
        'amenities', 'is_active'
    ];

    protected $casts = [
        'amenities' => 'array',
        'is_active' => 'boolean',
    ];

    public function bookings() {
        return $this->hasMany(Booking::class);
    }
}