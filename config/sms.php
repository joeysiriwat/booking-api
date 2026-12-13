<?php

return [

    /*
    |--------------------------------------------------------------------------
    | SMS OTP 2FA Toggle
    |--------------------------------------------------------------------------
    |
    | ปิดไว้เป็นค่าเริ่มต้น (false) เพื่อให้ deploy ได้ปลอดภัยก่อนตั้งค่า
    | ThaiBulkSMS credentials และเพิ่มเบอร์มือถือให้ผู้ใช้ในระบบ
    |
    */

    'otp_enabled' => filter_var(env('SMS_OTP_ENABLED', false), FILTER_VALIDATE_BOOLEAN),

    /*
    |--------------------------------------------------------------------------
    | SMS Driver
    |--------------------------------------------------------------------------
    |
    | รองรับ: "thaibulksms" | "log"
    |
    */

    'driver' => env('SMS_DRIVER', 'log'),

    /*
    |--------------------------------------------------------------------------
    | OTP & Trusted Device Settings
    |--------------------------------------------------------------------------
    */

    'otp_ttl_minutes'       => (int) env('SMS_OTP_TTL_MINUTES', 5),
    'otp_max_attempts'      => (int) env('SMS_OTP_MAX_ATTEMPTS', 5),
    'otp_resend_cooldown'   => (int) env('SMS_OTP_RESEND_COOLDOWN', 60),
    'trusted_device_days'   => (int) env('SMS_TRUSTED_DEVICE_DAYS', 30),
    'trusted_device_cookie' => env('SMS_TRUSTED_DEVICE_COOKIE', 'stayease_trusted_device'),

    /*
    |--------------------------------------------------------------------------
    | ThaiBulkSMS API v2
    |--------------------------------------------------------------------------
    |
    | Endpoint: POST https://api-v2.thaibulksms.com/sms (HTTP Basic Auth)
    |
    */

    'thaibulksms' => [
        'endpoint'   => env('THAIBULKSMS_ENDPOINT', 'https://api-v2.thaibulksms.com/sms'),
        'api_key'    => env('THAIBULKSMS_API_KEY', ''),
        'api_secret' => env('THAIBULKSMS_API_SECRET', ''),
        'sender'     => env('THAIBULKSMS_SENDER', 'DEMO'),
        'force'      => env('THAIBULKSMS_FORCE', 'standard'), // standard | corporate
        'timeout'    => (int) env('THAIBULKSMS_TIMEOUT', 10),
    ],

];
