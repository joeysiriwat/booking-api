<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Services\SmsService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rule;

class UserController extends Controller
{
    /**
     * GET /api/users — รายชื่อ user ทั้งหมด (admin only)
     */
    public function index()
    {
        return response()->json(
            User::select('id', 'name', 'email', 'phone', 'phone_verified_at', 'role', 'avatar', 'created_at')
                ->orderBy('role')
                ->orderBy('name')
                ->get()
        );
    }

    /**
     * POST /api/users — สร้าง user ใหม่ (admin only)
     */
    public function store(Request $request)
    {
        if ($request->has('phone')) {
            $request->merge([
                'phone' => SmsService::normalizeThaiPhone($request->input('phone')),
            ]);
        }

        $data = $request->validate([
            'name'     => 'required|string|max:100',
            'email'    => 'required|email|max:100|unique:users,email',
            'phone'    => ['nullable', 'string', 'max:20', 'regex:/^0[689]\d{8}$/'],
            'password' => 'required|string|min:8',
            'role'     => 'required|in:admin,staff',
        ], [
            'phone.regex' => 'กรุณากรอกเบอร์มือถือไทย 10 หลัก เช่น 0812345678',
        ]);

        $data['password'] = Hash::make($data['password']);
        $user = User::create($data);

        return response()->json($this->payload($user), 201);
    }

    /**
     * PUT /api/users/{user} — แก้ไข user (admin only)
     */
    public function update(Request $request, User $user)
    {
        if ($request->has('phone')) {
            $request->merge([
                'phone' => SmsService::normalizeThaiPhone($request->input('phone')),
            ]);
        }

        $data = $request->validate([
            'name'     => 'sometimes|string|max:100',
            'email'    => ['sometimes', 'email', 'max:100', Rule::unique('users', 'email')->ignore($user->id)],
            'phone'    => ['sometimes', 'nullable', 'string', 'max:20', 'regex:/^0[689]\d{8}$/'],
            'role'     => 'sometimes|in:admin,staff',
            'password' => 'sometimes|nullable|string|min:8',
        ], [
            'phone.regex' => 'กรุณากรอกเบอร์มือถือไทย 10 หลัก เช่น 0812345678',
        ]);

        // ถ้าลดสิทธิ์ admin คนสุดท้าย → ห้าม
        if (isset($data['role']) && $data['role'] !== 'admin'
            && $user->role === 'admin'
            && User::where('role', 'admin')->count() <= 1) {
            return response()->json(['message' => 'ต้องมี admin อย่างน้อย 1 คน'], 422);
        }

        $revokeTrustedDevices = false;

        if (!empty($data['password'])) {
            $data['password'] = Hash::make($data['password']);
            $revokeTrustedDevices = true;
        } else {
            unset($data['password']);
        }

        // ถ้าเปลี่ยนเบอร์มือถือ → รีเซ็ตสถานะยืนยันเบอร์ + ยกเลิกอุปกรณ์ที่จำไว้
        if (array_key_exists('phone', $data) && $data['phone'] !== $user->phone) {
            $data['phone_verified_at'] = null;
            $revokeTrustedDevices = true;
        }

        $user->update($data);

        if ($revokeTrustedDevices) {
            $user->trustedDevices()->delete();
        }

        return response()->json($this->payload($user->fresh()));
    }

    /**
     * DELETE /api/users/{user} — ลบ user (admin only)
     */
    public function destroy(Request $request, User $user)
    {
        // ห้ามลบบัญชีตัวเอง
        if ($request->user()->id === $user->id) {
            return response()->json(['message' => 'ไม่สามารถลบบัญชีตัวเองได้'], 422);
        }

        // ต้องเหลือ admin อย่างน้อย 1 คน
        if ($user->role === 'admin' && User::where('role', 'admin')->count() <= 1) {
            return response()->json(['message' => 'ต้องมี admin อย่างน้อย 1 คน'], 422);
        }

        $user->delete();

        return response()->json(['message' => 'ลบผู้ใช้แล้ว']);
    }

    private function payload(User $user): array
    {
        return [
            'id'                => $user->id,
            'name'              => $user->name,
            'email'             => $user->email,
            'phone'             => $user->phone,
            'phone_verified_at' => $user->phone_verified_at,
            'role'              => $user->role,
        ];
    }
}
