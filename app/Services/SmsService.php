<?php

namespace App\Services;

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use InvalidArgumentException;
use RuntimeException;

class SmsService
{
    public const MAX_SINGLE_CREDIT_LENGTH = 50;

    /**
     * แปลงเบอร์มือถือไทยให้อยู่ในรูปแบบมาตรฐาน 0XXXXXXXXX (10 หลัก)
     * รองรับอินพุตเช่น 081-234-5678, 081 234 5678, +66812345678, 66812345678
     */
    public static function normalizeThaiPhone(?string $phone): ?string
    {
        if ($phone === null) {
            return null;
        }

        $clean = preg_replace('/[\s\-\(\)\.]+/', '', trim($phone));
        if ($clean === '' || $clean === null) {
            return null;
        }

        if (str_starts_with($clean, '+66')) {
            $clean = '0' . substr($clean, 3);
        } elseif (str_starts_with($clean, '66') && strlen($clean) === 11) {
            $clean = '0' . substr($clean, 2);
        }

        return $clean;
    }

    /**
     * ตรวจสอบว่าเป็นเบอร์มือถือไทยที่ถูกต้อง (06, 08, 09 รวม 10 หลัก)
     */
    public static function isValidThaiMobile(?string $phone): bool
    {
        $normalized = self::normalizeThaiPhone($phone);

        return $normalized !== null && preg_match('/^0[689]\d{8}$/', $normalized) === 1;
    }

    /**
     * บังเลขกลางของเบอร์มือถือสำหรับแสดงบนหน้า Login (เช่น 081-XXX-5678)
     */
    public static function maskPhone(string $phone): string
    {
        $normalized = self::normalizeThaiPhone($phone) ?? $phone;
        if (strlen($normalized) === 10) {
            return substr($normalized, 0, 3) . '-XXX-' . substr($normalized, -4);
        }

        return str_repeat('X', max(0, strlen($normalized) - 4)) . substr($normalized, -4);
    }

    /**
     * สร้างข้อความ OTP สั้น ≤ 50 ตัวอักษร (= 1 เครดิต SMS แม้เป็นภาษาไทย)
     */
    public static function formatOtpMessage(string $code, string $refCode, ?int $ttlMinutes = null): string
    {
        $ttl = $ttlMinutes ?? (int) config('sms.otp_ttl_minutes', 5);
        $message = "StayEase OTP: {$code} (Ref: {$refCode}) {$ttl} นาที";

        if (mb_strlen($message) > self::MAX_SINGLE_CREDIT_LENGTH) {
            $message = "OTP: {$code} (Ref: {$refCode}) {$ttl} นาที";
        }

        return $message;
    }

    /**
     * ส่งข้อความ SMS ผ่าน driver ที่กำหนด (thaibulksms | log)
     *
     * @return array<string, mixed>
     */
    public function send(string $phone, string $message, ?string $driverOverride = null): array
    {
        $normalized = self::normalizeThaiPhone($phone);
        if (!self::isValidThaiMobile($normalized)) {
            throw new InvalidArgumentException("เบอร์มือถือไม่ถูกต้อง: {$phone}");
        }

        $driver = strtolower((string) ($driverOverride ?: config('sms.driver', 'log')));
        $length = mb_strlen($message);

        if ($driver === 'log') {
            Log::info('[SMS:log] ส่ง SMS (โหมด log)', [
                'msisdn'  => $normalized,
                'message' => $message,
                'length'  => $length,
            ]);

            return [
                'ok'      => true,
                'driver'  => 'log',
                'msisdn'  => $normalized,
                'length'  => $length,
                'message' => $message,
            ];
        }

        if ($driver === 'thaibulksms') {
            return $this->sendViaThaiBulkSms($normalized, $message, $length);
        }

        throw new InvalidArgumentException("ไม่รองรับ SMS_DRIVER: {$driver} (รองรับเฉพาะ thaibulksms หรือ log)");
    }

    /**
     * ส่ง SMS ผ่าน ThaiBulkSMS API v2 (POST https://api-v2.thaibulksms.com/sms + Basic Auth)
     *
     * @return array<string, mixed>
     */
    private function sendViaThaiBulkSms(string $msisdn, string $message, int $length): array
    {
        $cfg       = config('sms.thaibulksms', []);
        $endpoint  = (string) ($cfg['endpoint'] ?? 'https://api-v2.thaibulksms.com/sms');
        $apiKey    = (string) ($cfg['api_key'] ?? '');
        $apiSecret = (string) ($cfg['api_secret'] ?? '');
        $sender    = (string) ($cfg['sender'] ?? '');
        $force     = (string) ($cfg['force'] ?? 'standard');
        $timeout   = (int) ($cfg['timeout'] ?? 10);

        if ($apiKey === '' || $apiSecret === '' || $sender === '') {
            throw new RuntimeException('ยังไม่ได้ตั้งค่า THAIBULKSMS_API_KEY, THAIBULKSMS_API_SECRET หรือ THAIBULKSMS_SENDER');
        }

        $payload = [
            'msisdn'  => $msisdn,
            'message' => $message,
            'sender'  => $sender,
        ];

        if ($force !== '') {
            $payload['force'] = $force;
        }

        $response = Http::withBasicAuth($apiKey, $apiSecret)
            ->asForm()
            ->acceptJson()
            ->timeout($timeout)
            ->post($endpoint, $payload);

        $json = $response->json();

        if (!$response->successful() || (is_array($json) && isset($json['error']))) {
            $errorDetail = is_array($json)
                ? ($json['error']['description'] ?? $json['error']['name'] ?? $json['message'] ?? $response->body())
                : $response->body();

            Log::error('[SMS:thaibulksms] ส่ง SMS ไม่สำเร็จ', [
                'status' => $response->status(),
                'msisdn' => self::maskPhone($msisdn),
                'length' => $length,
                'error'  => $errorDetail,
            ]);

            throw new RuntimeException("ThaiBulkSMS API error (HTTP {$response->status()}): {$errorDetail}");
        }

        Log::info('[SMS:thaibulksms] ส่ง SMS สำเร็จ', [
            'msisdn'           => self::maskPhone($msisdn),
            'length'           => $length,
            'total_use_credit' => is_array($json) ? ($json['total_use_credit'] ?? null) : null,
            'remaining_credit' => is_array($json) ? ($json['remaining_credit'] ?? null) : null,
        ]);

        return [
            'ok'               => true,
            'driver'           => 'thaibulksms',
            'msisdn'           => $msisdn,
            'length'           => $length,
            'total_use_credit' => is_array($json) ? ($json['total_use_credit'] ?? null) : null,
            'remaining_credit' => is_array($json) ? ($json['remaining_credit'] ?? null) : null,
            'response'         => $json,
        ];
    }
}
