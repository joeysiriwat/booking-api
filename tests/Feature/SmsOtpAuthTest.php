<?php

use App\Models\LoginOtp;
use App\Models\TrustedDevice;
use App\Models\User;
use App\Services\SmsService;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\RateLimiter;

beforeEach(function () {
    RateLimiter::clear('login:admin@example.com|127.0.0.1');
    RateLimiter::clear('login-ip:127.0.0.1');
    RateLimiter::clear('otp-verify-ip:127.0.0.1');
    RateLimiter::clear('otp-send:ip:127.0.0.1');
});

test('OTP message stays within 50 characters for 1 SMS credit', function () {
    $msg = SmsService::formatOtpMessage('987654', 'AB12', 5);

    expect(mb_strlen($msg))->toBeLessThanOrEqual(50)
        ->and($msg)->toContain('987654')
        ->and($msg)->toContain('Ref: AB12');
});

test('login succeeds directly when SMS_OTP_ENABLED is false', function () {
    config(['sms.otp_enabled' => false]);

    $user = User::factory()->create([
        'email'    => 'admin@example.com',
        'password' => Hash::make('password123'),
        'role'     => 'admin',
    ]);

    $response = $this->withHeaders(['Referer' => 'http://localhost'])
        ->postJson('/api/login', [
            'email'    => 'admin@example.com',
            'password' => 'password123',
        ]);

    $response->assertOk()
        ->assertJsonPath('user.id', $user->id)
        ->assertJsonMissingPath('otp_required');
});

test('login rejects user without phone when SMS_OTP_ENABLED is true', function () {
    config(['sms.otp_enabled' => true]);

    User::factory()->create([
        'email'    => 'admin@example.com',
        'password' => Hash::make('password123'),
        'phone'    => null,
        'role'     => 'admin',
    ]);

    $this->withHeaders(['Referer' => 'http://localhost'])
        ->postJson('/api/login', [
            'email'    => 'admin@example.com',
            'password' => 'password123',
        ])
        ->assertStatus(422);
});

test('full SMS OTP 2FA flow via ThaiBulkSMS API v2 with 30-day trusted device', function () {
    config([
        'sms.otp_enabled'            => true,
        'sms.driver'                 => 'thaibulksms',
        'sms.thaibulksms.endpoint'   => 'https://api-v2.thaibulksms.com/sms',
        'sms.thaibulksms.api_key'    => 'test-key',
        'sms.thaibulksms.api_secret' => 'test-secret',
        'sms.thaibulksms.sender'     => 'StayEase',
        'sms.thaibulksms.force'      => 'standard',
    ]);

    $capturedMessage = null;
    Http::fake([
        'https://api-v2.thaibulksms.com/sms' => function ($request) use (&$capturedMessage) {
            expect($request->hasHeader('Authorization'))->toBeTrue();
            expect($request['msisdn'])->toBe('0812345678');
            expect($request['sender'])->toBe('StayEase');
            expect($request['force'])->toBe('standard');
            $capturedMessage = $request['message'];
            expect(mb_strlen($capturedMessage))->toBeLessThanOrEqual(50);

            return Http::response([
                'remaining_credit' => 99,
                'total_use_credit' => 1,
            ], 200);
        },
    ]);

    $user = User::factory()->create([
        'email'    => 'admin@example.com',
        'password' => Hash::make('password123'),
        'phone'    => '0812345678',
        'role'     => 'admin',
    ]);

    // Step 1: Login → gets OTP challenge (not authenticated yet)
    $step1 = $this->withHeaders(['Referer' => 'http://localhost'])
        ->postJson('/api/login', [
            'email'    => 'admin@example.com',
            'password' => 'password123',
        ]);

    $step1->assertOk()
        ->assertJsonPath('otp_required', true)
        ->assertJsonPath('phone_masked', '081-XXX-5678')
        ->assertJsonPath('trusted_device_days', 30);

    $this->assertGuest();

    $challengeToken = $step1->json('challenge_token');
    $refCode        = $step1->json('ref_code');

    expect($capturedMessage)->toContain("Ref: {$refCode}");
    preg_match('/OTP:\s*(\d{6})/', $capturedMessage, $m);
    $otpCode = $m[1] ?? '';
    expect($otpCode)->toHaveLength(6);

    // Wrong OTP attempt
    $this->withHeaders(['Referer' => 'http://localhost'])
        ->postJson('/api/login/otp/verify', [
            'challenge_token' => $challengeToken,
            'code'            => $otpCode === '000000' ? '111111' : '000000',
        ])
        ->assertStatus(422)
        ->assertJsonPath('remaining_attempts', 4);

    // Step 2: Verify OTP with trust_device = true
    $step2 = $this->withHeaders(['Referer' => 'http://localhost'])
        ->postJson('/api/login/otp/verify', [
            'challenge_token' => $challengeToken,
            'code'            => $otpCode,
            'trust_device'    => true,
        ]);

    $step2->assertOk()
        ->assertJsonPath('user.id', $user->id)
        ->assertCookie(config('sms.trusted_device_cookie'));

    expect($user->fresh()->phone_verified_at)->not->toBeNull();
    expect(TrustedDevice::where('user_id', $user->id)->count())->toBe(1);

    // Extract raw cookie value set by response
    $cookieName = config('sms.trusted_device_cookie');
    $cookie     = collect($step2->headers->getCookies())->first(fn ($c) => $c->getName() === $cookieName);
    expect($cookie)->not->toBeNull();

    // Logout, then re-login with trusted device cookie → bypasses OTP!
    $this->withHeaders(['Referer' => 'http://localhost'])->postJson('/api/logout')->assertOk();

    $reLogin = $this->withCredentials()
        ->withHeaders(['Referer' => 'http://localhost'])
        ->withUnencryptedCookie($cookieName, $cookie->getValue())
        ->postJson('/api/login', [
            'email'    => 'admin@example.com',
            'password' => 'password123',
        ]);

    $reLogin->assertOk()
        ->assertJsonPath('user.id', $user->id)
        ->assertJsonPath('trusted_device', true)
        ->assertJsonMissingPath('otp_required');
});

test('resend OTP enforces cooldown and issues new ref after cooldown', function () {
    config([
        'sms.otp_enabled'         => true,
        'sms.driver'              => 'log',
        'sms.otp_resend_cooldown' => 60,
    ]);

    $user = User::factory()->create([
        'email'    => 'admin@example.com',
        'password' => Hash::make('password123'),
        'phone'    => '0891112222',
        'role'     => 'admin',
    ]);

    $step1 = $this->withHeaders(['Referer' => 'http://localhost'])
        ->postJson('/api/login', [
            'email'    => 'admin@example.com',
            'password' => 'password123',
        ])->assertOk();

    $token = $step1->json('challenge_token');

    // Immediate resend blocked by 60s cooldown
    $this->withHeaders(['Referer' => 'http://localhost'])
        ->postJson('/api/login/otp/resend', ['challenge_token' => $token])
        ->assertStatus(429);

    // Clear cooldown and resend succeeds with new challenge_token
    RateLimiter::clear('otp-cooldown:user:' . $user->id);

    $resent = $this->withHeaders(['Referer' => 'http://localhost'])
        ->postJson('/api/login/otp/resend', ['challenge_token' => $token])
        ->assertOk()
        ->assertJsonPath('otp_required', true);

    expect($resent->json('challenge_token'))->not->toBe($token);
});

test('login endpoint rate limits repeated failed password attempts', function () {
    config(['sms.otp_enabled' => false]);

    User::factory()->create([
        'email'    => 'admin@example.com',
        'password' => Hash::make('correct-password'),
        'role'     => 'admin',
    ]);

    for ($i = 0; $i < 5; $i++) {
        $this->withHeaders(['Referer' => 'http://localhost'])
            ->postJson('/api/login', [
                'email'    => 'admin@example.com',
                'password' => 'wrong-password',
            ])
            ->assertStatus(422);
    }

    $this->withHeaders(['Referer' => 'http://localhost'])
        ->postJson('/api/login', [
            'email'    => 'admin@example.com',
            'password' => 'wrong-password',
        ])
        ->assertStatus(429);
});

test('admin can create and update user phone and phone change revokes trusted devices', function () {
    $admin = User::factory()->create(['role' => 'admin']);

    $created = $this->actingAs($admin)
        ->postJson('/api/users', [
            'name'     => 'Staff A',
            'email'    => 'staffa@example.com',
            'phone'    => '081-234-5678',
            'password' => 'secret1234',
            'role'     => 'staff',
        ])
        ->assertStatus(201)
        ->assertJsonPath('phone', '0812345678');

    $staff = User::findOrFail($created->json('id'));
    $staff->forceFill(['phone_verified_at' => now()])->save();
    TrustedDevice::create([
        'user_id'    => $staff->id,
        'token_hash' => hash('sha256', str_repeat('a', 64)),
        'expires_at' => now()->addDays(30),
    ]);

    // Update phone → resets phone_verified_at and deletes trusted devices
    $this->actingAs($admin)
        ->putJson("/api/users/{$staff->id}", [
            'phone' => '+66899998888',
        ])
        ->assertOk()
        ->assertJsonPath('phone', '0899998888')
        ->assertJsonPath('phone_verified_at', null);

    expect(TrustedDevice::where('user_id', $staff->id)->count())->toBe(0);
});

test('artisan sms:test command works with log driver and validates phone', function () {
    config(['sms.driver' => 'log']);

    $this->artisan('sms:test', ['phone' => '081-234-5678'])
        ->assertExitCode(0);

    $this->artisan('sms:test', ['phone' => '12345'])
        ->assertExitCode(1);
});
