<?php

use App\Http\Controllers\AuthController;
use App\Http\Controllers\BookingController;
use App\Http\Controllers\RoomController;
use App\Http\Controllers\UserController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Public — login & SMS OTP 2FA เท่านั้น
|--------------------------------------------------------------------------
*/
Route::middleware('throttle:30,1')->group(function () {
    Route::post('/login',            [AuthController::class, 'login']);
    Route::post('/login/otp/verify', [AuthController::class, 'verifyOtp']);
    Route::post('/login/otp/resend', [AuthController::class, 'resendOtp']);
});

/*
|--------------------------------------------------------------------------
| Protected — ต้อง login (auth:sanctum)
|--------------------------------------------------------------------------
*/
Route::middleware('auth:sanctum')->group(function () {
    // ── Auth ──
    Route::post('/logout', [AuthController::class, 'logout']);
    Route::get('/me',      [AuthController::class, 'me']);

    // ── Admin only ──
    Route::middleware('admin')->group(function () {
        // จัดการผู้ใช้
        Route::apiResource('users', UserController::class)
            ->only(['index', 'store', 'update', 'destroy']);

        // เรียงห้อง
        Route::post('/rooms/reorder', [RoomController::class, 'reorder']);

        // ลบห้อง / ลบ booking (admin only)
        Route::delete('/rooms/{room}',       [RoomController::class, 'destroy'])
            ->name('api.rooms.destroy');
        Route::delete('/bookings/{booking}', [BookingController::class, 'destroy'])
            ->name('api.bookings.destroy');
    });

    // ── Dashboard ──
    Route::get('/dashboard', [BookingController::class, 'dashboard']);
    Route::get('/rooms/availability', [BookingController::class, 'availability']);
    Route::patch('/bookings/{booking}/status', [BookingController::class, 'updateStatus']);

    // ── Rooms / Bookings (admin + staff) — exclude destroy เพราะย้ายไป admin group ──
    Route::apiResource('rooms', RoomController::class)
        ->except(['destroy'])
        ->names([
            'index'  => 'api.rooms.index',
            'store'  => 'api.rooms.store',
            'show'   => 'api.rooms.show',
            'update' => 'api.rooms.update',
        ]);

    Route::apiResource('bookings', BookingController::class)
        ->except(['destroy'])
        ->names([
            'index'  => 'api.bookings.index',
            'store'  => 'api.bookings.store',
            'show'   => 'api.bookings.show',
            'update' => 'api.bookings.update',
        ]);
});
