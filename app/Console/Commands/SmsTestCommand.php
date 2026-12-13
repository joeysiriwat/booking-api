<?php

namespace App\Console\Commands;

use App\Services\SmsService;
use Illuminate\Console\Command;
use Throwable;

class SmsTestCommand extends Command
{
    protected $signature = 'sms:test
                            {phone : เบอร์มือถือปลายทาง เช่น 0812345678}
                            {--message= : ข้อความทดสอบ (แนะนำ ≤ 50 ตัวอักษร = 1 เครดิต)}
                            {--driver= : ระบุ driver ชั่วคราว (thaibulksms|log)}';

    protected $description = 'ทดสอบส่ง SMS ผ่าน ThaiBulkSMS API v2 หรือ log driver';

    public function handle(SmsService $sms): int
    {
        $rawPhone = (string) $this->argument('phone');
        $driver   = $this->option('driver') ?: (string) config('sms.driver', 'log');
        $message  = $this->option('message') ?: SmsService::formatOtpMessage('123456', 'TEST');
        $length   = mb_strlen($message);

        $this->line('─── SMS Configuration ───');
        $this->line('SMS_OTP_ENABLED : ' . (config('sms.otp_enabled') ? 'true' : 'false'));
        $this->line('SMS_DRIVER      : ' . $driver);
        $this->line('Sender          : ' . (config('sms.thaibulksms.sender') ?: '(not set)'));
        $this->line('Force           : ' . (config('sms.thaibulksms.force') ?: '(default)'));
        $this->line('Message         : ' . $message . " ({$length} ตัวอักษร)");

        if ($length > SmsService::MAX_SINGLE_CREDIT_LENGTH) {
            $this->warn('คำเตือน: ข้อความยาวเกิน 50 ตัวอักษร อาจถูกคิดมากกว่า 1 เครดิต SMS');
        }

        if (!SmsService::isValidThaiMobile($rawPhone)) {
            $this->error("เบอร์มือถือไม่ถูกต้อง: {$rawPhone} (ตัวอย่างที่ถูกต้อง: 0812345678)");
            return self::FAILURE;
        }

        try {
            $result = $sms->send($rawPhone, $message, $driver);

            $this->info("ส่ง SMS สำเร็จ! [driver={$result['driver']}, msisdn={$result['msisdn']}, length={$result['length']}]");

            if (isset($result['total_use_credit']) || isset($result['remaining_credit'])) {
                $this->line(sprintf(
                    'เครดิตที่ใช้: %s | เครดิตคงเหลือ: %s',
                    $result['total_use_credit'] ?? '-',
                    $result['remaining_credit'] ?? '-'
                ));
            } elseif ($result['driver'] === 'log') {
                $this->comment('โหมด log: ตรวจสอบข้อความได้ที่ storage/logs/laravel.log');
            }

            return self::SUCCESS;
        } catch (Throwable $e) {
            $this->error('ส่ง SMS ไม่สำเร็จ: ' . $e->getMessage());
            return self::FAILURE;
        }
    }
}
