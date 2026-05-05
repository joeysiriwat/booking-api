<?php
namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Guest extends Model {
    protected $fillable = [
        'name', 'email', 'phone', 
        'id_card', 'nationality', 'notes'
    ];

    public function bookings() {
        return $this->hasMany(Booking::class);
    }
}