<?php
use App\Http\Controllers\BookingController;
use App\Http\Controllers\RoomController;
use Illuminate\Support\Facades\Route;

Route::get('/dashboard', [BookingController::class, 'dashboard']);
Route::get('/rooms/availability', [BookingController::class, 'availability']);
Route::apiResource('rooms', RoomController::class);
Route::apiResource('bookings', BookingController::class);