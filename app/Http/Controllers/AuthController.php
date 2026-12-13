<?php

namespace App\Http\Controllers;

use App\Models\LoginOtp;
use App\Models\TrustedDevice;
use App\Models\User;
use App\Services\SmsService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Throwable;

class AuthController extends Controller
{
    public function __construct(private readonly SmsService $smsService)
    {
    }

    /**
     * POST /api/login
     * Login ด้วย email + password (Sanctum SPA cookie-based / session)
     * หากเปิด SMS_OTP_ENABLED=true จะเช็คอุปกรณ์ที่จำไว้ 30 วันก่อน หากไม่ใช่จะส่ง OTP 6 หลัก + Ref
     */
    public function login(Request $request): JsonResponse
    {
        $credentials = $request->validate([
            'email'    => 'required|email',
            'password' => 'required|string',
        ]);

        $emailKey = 'login:' . mb_strtolower(trim($credentials['email'])) . '|' . $request->ip();
        $ipKey    = 'login-ip:' . $request->ip();

        if (RateLimiter::tooManyAttempts($emailKey, 5) || RateLimiter::tooManyAttempts($ipKey, 20)) {
            $seconds = max(
                RateLimiter::availableIn($emailKey),
                RateLimiter::availableIn($ipKey)
            );

            return response()->json([
                'message'     => "ลองเข้าสู่ระบบบ่อยเกินไป กรุณารออีก {$seconds} วินาที",
                'retry_after' => $seconds,
            ], 429);
        }

        $user = User::where('email', $credentials['email'])->first();

        if (!$user || !Hash::check($credentials['password'], (string) $user->password)) {
            RateLimiter::hit($emailKey, 60);
            RateLimiter::hit($ipKey, 60);

            throw ValidationException::withMessages([
                'email' => ['อีเมลหรือรหัสผ่านไม่ถูกต้อง'],
            ]);
        }

        RateLimiter::clear($emailKey);

        $remember = $request->boolean('remember');

        // โหมดปกติ (SMS_OTP_ENABLED=false) → เข้าระบบทันที
        if (!config('sms.otp_enabled', false)) {
            return $this->completeLogin($request, $user, $remember);
        }

        // โหมด SMS OTP 2FA → เช็คอุปกรณ์ที่จำไว้ 30 วันก่อน
        $trustedDevice = $this->findValidTrustedDevice($request, $user);
        if ($trustedDevice !== null) {
            $trustedDevice->forceFill(['last_used_at' => now()])->save();

            return $this->completeLogin($request, $user, $remember, [
                'trusted_device' => true,
            ]);
        }

        // ต้องมีเบอร์มือถือในโปรไฟล์ผู้ใช้เพื่อรับ OTP
        if (!SmsService::isValidThaiMobile($user->phone)) {
            throw ValidationException::withMessages([
                'email' => ['บัญชีนี้ยังไม่ได้ตั้งค่าเบอร์มือถือสำหรับรับ OTP กรุณาติดต่อผู้ดูแลระบบ'],
            ]);
        }

        return $this->issueOtpChallenge($request, $user, $remember);
    }

    /**
     * POST /api/login/otp/verify
     * ยืนยันรหัส OTP 6 หลัก และเลือกจำอุปกรณ์ 30 วันได้
     */
    public function verifyOtp(Request $request): JsonResponse
    {
        $data = $request->validate([
            'challenge_token' => 'required|string|size:64',
            'code'            => 'required|digits:6',
            'trust_device'    => 'sometimes|boolean',
        ], [
            'code.digits' => 'กรุณากรอกรหัส OTP ตัวเลข 6 หลัก',
        ]);

        $ipKey = 'otp-verify-ip:' . $request->ip();
        if (RateLimiter::tooManyAttempts($ipKey, 15)) {
            $seconds = RateLimiter::availableIn($ipKey);

            return response()->json([
                'message'     => "ยืนยันรหัส OTP บ่อยเกินไป กรุณารออีก {$seconds} วินาที",
                'retry_after' => $seconds,
            ], 429);
        }

        $otp = LoginOtp::with('user')
            ->where('challenge_token', $data['challenge_token'])
            ->whereNull('used_at')
            ->first();

        if (!$otp || $otp->isExpired() || !$otp->user) {
            RateLimiter::hit($ipKey, 60);

            return response()->json([
                'message' => 'รหัส OTP หมดอายุหรือไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่',
            ], 422);
        }

        $maxAttempts = (int) config('sms.otp_max_attempts', 5);
        if ($otp->attempts >= $maxAttempts) {
            $otp->forceFill(['used_at' => now()])->save();

            return response()->json([
                'message' => 'กรอกรหัส OTP ผิดเกินจำนวนครั้งที่กำหนด กรุณาเข้าสู่ระบบใหม่',
            ], 429);
        }

        if (!Hash::check($data['code'], $otp->code_hash)) {
            RateLimiter::hit($ipKey, 60);
            $otp->increment('attempts');
            $remaining = max(0, $maxAttempts - $otp->attempts);

            if ($remaining === 0) {
                $otp->forceFill(['used_at' => now()])->save();

                return response()->json([
                    'message' => 'กรอกรหัส OTP ผิดเกินจำนวนครั้งที่กำหนด กรุณาเข้าสู่ระบบใหม่',
                ], 429);
            }

            return response()->json([
                'message'            => "รหัส OTP ไม่ถูกต้อง (เหลือโอกาสอีก {$remaining} ครั้ง)",
                'remaining_attempts' => $remaining,
            ], 422);
        }

        RateLimiter::clear($ipKey);

        $otp->forceFill(['used_at' => now()])->save();

        $user = $otp->user;
        if ($user->phone_verified_at === null) {
            $user->forceFill(['phone_verified_at' => now()])->save();
        }

        $response = $this->completeLogin($request, $user, (bool) $otp->remember_session);

        // จำอุปกรณ์ 30 วันด้วย HttpOnly cookie + token hash ในฐานข้อมูล
        if ($request->boolean('trust_device')) {
            $cookie = $this->createTrustedDeviceCookie($request, $user);
            $response->withCookie($cookie);
        }

        return $response;
    }

    /**
     * POST /api/login/otp/resend
     * ขอรหัส OTP ใหม่จาก challenge ปัจจุบัน (มี cooldown 60 วินาที + rate limit)
     */
    public function resendOtp(Request $request): JsonResponse
    {
        $data = $request->validate([
            'challenge_token' => 'required|string|size:64',
        ]);

        $otp = LoginOtp::with('user')
            ->where('challenge_token', $data['challenge_token'])
            ->whereNull('used_at')
            ->first();

        if (!$otp || !$otp->user || $otp->created_at->lt(now()->subMinutes(15))) {
            return response()->json([
                'message' => 'เซสชัน OTP หมดอายุแล้ว กรุณาเข้าสู่ระบบใหม่อีกครั้ง',
            ], 422);
        }

        $user        = $otp->user;
        $cooldownKey = 'otp-cooldown:user:' . $user->id;
        if (RateLimiter::tooManyAttempts($cooldownKey, 1)) {
            $seconds = RateLimiter::availableIn($cooldownKey);

            return response()->json([
                'message'     => "กรุณารออีก {$seconds} วินาที ก่อนขอรหัส OTP ใหม่",
                'retry_after' => $seconds,
            ], 429);
        }

        if (!SmsService::isValidThaiMobile($user->phone)) {
            return response()->json([
                'message' => 'ไม่พบเบอร์มือถือที่ถูกต้องสำหรับบัญชีนี้',
            ], 422);
        }

        return $this->issueOtpChallenge($request, $user, (bool) $otp->remember_session);
    }

    /**
     * POST /api/logout
     */
    public function logout(Request $request): JsonResponse
    {
        Auth::guard('web')->logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return response()->json(['message' => 'ออกจากระบบแล้ว']);
    }

    /**
     * GET /api/me — ข้อมูล user ที่ login อยู่
     */
    public function me(Request $request): JsonResponse
    {
        return response()->json([
            'user' => $this->userPayload($request->user()),
        ]);
    }

    /**
     * ออก OTP 6 หลัก + รหัสอ้างอิง Ref + ส่ง SMS (พร้อม rate limit)
     */
    private function issueOtpChallenge(Request $request, User $user, bool $remember): JsonResponse
    {
        $userSendKey = 'otp-send:user:' . $user->id;
        $ipSendKey   = 'otp-send:ip:' . $request->ip();

        if (RateLimiter::tooManyAttempts($userSendKey, 5) || RateLimiter::tooManyAttempts($ipSendKey, 10)) {
            $seconds = max(
                RateLimiter::availableIn($userSendKey),
                RateLimiter::availableIn($ipSendKey)
            );

            return response()->json([
                'message'     => "ขอรหัส OTP บ่อยเกินไป กรุณารออีก {$seconds} วินาที",
                'retry_after' => $seconds,
            ], 429);
        }

        $phone      = SmsService::normalizeThaiPhone($user->phone);
        $ttlMinutes = (int) config('sms.otp_ttl_minutes', 5);
        $cooldown   = (int) config('sms.otp_resend_cooldown', 60);
        $code       = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        $refCode    = $this->generateRefCode();
        $token      = bin2hex(random_bytes(32));

        // ยกเลิก OTP เก่าที่ยังไม่ถูกใช้ของ user นี้
        LoginOtp::where('user_id', $user->id)
            ->whereNull('used_at')
            ->update(['used_at' => now()]);

        $otp = LoginOtp::create([
            'user_id'          => $user->id,
            'challenge_token'  => $token,
            'phone'            => $phone,
            'ref_code'         => $refCode,
            'code_hash'        => Hash::make($code),
            'attempts'         => 0,
            'remember_session' => $remember,
            'expires_at'       => now()->addMinutes($ttlMinutes),
            'ip_address'       => $request->ip(),
        ]);

        try {
            $message = SmsService::formatOtpMessage($code, $refCode, $ttlMinutes);
            $this->smsService->send($phone, $message);
        } catch (Throwable $e) {
            $otp->delete();
            Log::error('[Auth:OTP] ส่ง SMS OTP ไม่สำเร็จ', [
                'user_id' => $user->id,
                'error'   => $e->getMessage(),
            ]);

            return response()->json([
                'message' => 'ไม่สามารถส่ง SMS OTP ได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง',
            ], 503);
        }

        RateLimiter::hit($userSendKey, 900);
        RateLimiter::hit($ipSendKey, 900);
        RateLimiter::hit('otp-cooldown:user:' . $user->id, $cooldown);

        return response()->json([
            'otp_required'        => true,
            'challenge_token'     => $token,
            'ref_code'            => $refCode,
            'phone_masked'        => SmsService::maskPhone($phone),
            'expires_in'          => $ttlMinutes * 60,
            'resend_after'        => $cooldown,
            'trusted_device_days' => (int) config('sms.trusted_device_days', 30),
        ]);
    }

    /**
     * ยืนยันเข้าสู่ระบบและสร้าง session ใหม่ (ป้องกัน session fixation)
     */
    private function completeLogin(Request $request, User $user, bool $remember, array $extra = []): JsonResponse
    {
        Auth::guard('web')->login($user, $remember);
        $request->session()->regenerate();

        return response()->json(array_merge([
            'user' => $this->userPayload($user),
        ], $extra));
    }

    /**
     * ตรวจสอบ cookie อุปกรณ์ที่จำไว้ (30 วัน)
     */
    private function findValidTrustedDevice(Request $request, User $user): ?TrustedDevice
    {
        $cookieName = (string) config('sms.trusted_device_cookie', 'stayease_trusted_device');
        $rawToken   = $request->cookie($cookieName);

        if (!is_string($rawToken) || strlen($rawToken) !== 64) {
            return null;
        }

        return TrustedDevice::where('user_id', $user->id)
            ->where('token_hash', hash('sha256', $rawToken))
            ->where('expires_at', '>', now())
            ->first();
    }

    /**
     * สร้าง token จำอุปกรณ์ 30 วันและคืนค่า HttpOnly cookie
     */
    private function createTrustedDeviceCookie(Request $request, User $user)
    {
        $days       = (int) config('sms.trusted_device_days', 30);
        $cookieName = (string) config('sms.trusted_device_cookie', 'stayease_trusted_device');
        $rawToken   = bin2hex(random_bytes(32));

        // ล้างอุปกรณ์ที่หมดอายุแล้วของ user นี้
        TrustedDevice::where('user_id', $user->id)
            ->where('expires_at', '<=', now())
            ->delete();

        TrustedDevice::create([
            'user_id'      => $user->id,
            'token_hash'   => hash('sha256', $rawToken),
            'user_agent'   => Str::limit((string) $request->userAgent(), 255, ''),
            'ip_address'   => $request->ip(),
            'last_used_at' => now(),
            'expires_at'   => now()->addDays($days),
        ]);

        return cookie()->make(
            name: $cookieName,
            value: $rawToken,
            minutes: $days * 24 * 60,
            path: '/',
            domain: config('session.domain'),
            secure: $request->isSecure(),
            httpOnly: true,
            raw: false,
            sameSite: config('session.same_site', 'lax')
        );
    }

    /**
     * สร้างรหัสอ้างอิง Ref 4 ตัวอักษร (ตัดตัวที่สับสน 0, O, 1, I, L ออก)
     */
    private function generateRefCode(int $length = 4): string
    {
        $chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
        $max   = strlen($chars) - 1;
        $ref   = '';

        for ($i = 0; $i < $length; $i++) {
            $ref .= $chars[random_int(0, $max)];
        }

        return $ref;
    }

    /**
     * เลือกเฉพาะ field ที่ปลอดภัยส่งให้ frontend
     */
    private function userPayload($user): array
    {
        return [
            'id'                => $user->id,
            'name'              => $user->name,
            'email'             => $user->email,
            'phone'             => $user->phone,
            'phone_verified_at' => $user->phone_verified_at,
            'role'              => $user->role,
            'avatar'            => $user->avatar,
        ];
    }
}
