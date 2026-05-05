<?php

namespace App\Console\Commands;

use App\Models\Booking;
use App\Models\Guest;
use App\Models\Room;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class ImportBedBooking extends Command
{
    protected $signature = 'import:bedbooking {file : Path to CSV file}';
    protected $description = 'Import bookings from BedBooking CSV export';

    // Map BedBooking room names → local rooms
    private array $roomMap = [];

    // Map BedBooking status codes
    private array $statusMap = [
        '0' => 'pending',
        '1' => 'confirmed',
        '2' => 'pending',
        '3' => 'cancelled',
        '4' => 'checked_out',
        '5' => 'cancelled',
    ];

    public function handle(): void
    {
        $file = $this->argument('file');

        if (!file_exists($file)) {
            $this->error("File not found: {$file}");
            return;
        }

        $this->info("📂 Reading CSV file...");

        // ── Step 1: Create rooms ──────────────────────────────
        $this->createRooms();

        // ── Step 2: Read CSV ──────────────────────────────────
        $handle = fopen($file, 'r');
        $headers = fgetcsv($handle); // skip header row

        $imported = 0;
        $skipped  = 0;
        $errors   = 0;
        $bar = null;

        // Count lines for progress bar
        $total = 0;
        $tmpHandle = fopen($file, 'r');
        while (fgetcsv($tmpHandle)) $total++;
        fclose($tmpHandle);

        $bar = $this->output->createProgressBar($total - 1);
        $bar->start();

        DB::beginTransaction();
        try {
            while (($row = fgetcsv($handle)) !== false) {
                $bar->advance();

                // Map CSV columns
                $data = array_combine([
                    'ServerId','Status','StartTime','EndTime','ClientName','ClientPhone',
                    'ClientNote','UserId','ClientEmail','Price','PricePerDay','PriceType',
                    'PrePaymentType','CreateDate','Persons','Provision','ProvisionDate',
                    'PaymentOnPlaceDate','Deposit','Street','StreetNumber','LocalNumber',
                    'City','Post_code','Nationality','ArrivalTime','DepartureTime',
                    'RegistrationStatus','Service','RoomId','RoomName','ModifyDate',
                    'Provenance','Kids','KidsAge','Passport','IdentityCard','LocalTax',
                    'LocalTaxIncluded','RoomKey','CompanyName','CompanyStreet','CompanyCity',
                    'CompanyPostCode','CompanyCountry','CompanyVatID','PaymentMethodPre',
                    'PaymentMethodOnPlace','SingleBeds','TwinBeds',
                ], array_pad($row, 50, ''));

                // Skip cancelled
                if ($data['Status'] === '5') { $skipped++; continue; }

                // Parse dates (DD.MM.YYYY → YYYY-MM-DD)
                $checkIn  = $this->parseDate($data['StartTime']);
                $checkOut = $this->parseDate($data['EndTime']);

                if (!$checkIn || !$checkOut || $checkIn >= $checkOut) {
                    $skipped++;
                    continue;
                }

                // Find room
                $roomName = trim($data['RoomName']);
                $room = $this->findRoom($roomName);

                if (!$room) {
                    $this->newLine();
                    $this->warn("Room not found: {$roomName}");
                    $skipped++;
                    continue;
                }

                // Create or find guest
                $guestName  = trim($data['ClientName']) ?: 'Unknown';
                $guestPhone = trim($data['ClientPhone']) ?: null;
                $guestEmail = trim($data['ClientEmail']) ?: null;
                $guestNote  = trim($data['ClientNote'])  ?: null;

                $guest = Guest::firstOrCreate(
                    ['name' => $guestName, 'phone' => $guestPhone],
                    [
                        'name'  => $guestName,
                        'phone' => $guestPhone,
                        'email' => $guestEmail,
                        'notes' => $guestNote,
                    ]
                );

                // Skip if duplicate booking_ref
                $ref = 'BDB-' . $data['ServerId'];
                if (Booking::where('booking_ref', $ref)->exists()) {
                    $skipped++;
                    continue;
                }

                // Map status
                $status = $this->statusMap[$data['Status']] ?? 'confirmed';

                // Calculate nights & total
                $nights = (strtotime($checkOut) - strtotime($checkIn)) / 86400;
                $total  = floatval($data['Price']) ?: ($nights * $room->price_per_night);

                // Create booking
                Booking::create([
                    'booking_ref'      => $ref,
                    'room_id'          => $room->id,
                    'guest_id'         => $guest->id,
                    'check_in'         => $checkIn,
                    'check_out'        => $checkOut,
                    'num_guests'       => max(1, intval($data['Persons'])),
                    'total_amount'     => $total,
                    'deposit_amount'   => floatval($data['Provision']) ?: 0,
                    'status'           => $status,
                    'source'           => 'direct',
                    'special_requests' => $guestNote,
                    'notes'            => null,
                    'created_by'       => null,
                ]);

                $imported++;
            }

            DB::commit();
        } catch (\Exception $e) {
            DB::rollBack();
            $this->newLine();
            $this->error("Import failed: " . $e->getMessage());
            return;
        }

        fclose($handle);
        $bar->finish();
        $this->newLine(2);

        $this->info("✅ Import complete!");
        $this->table(['Imported', 'Skipped'], [[$imported, $skipped]]);

        $this->info("📊 Rooms created: " . Room::count());
        $this->info("📋 Total bookings: " . Booking::count());
        $this->info("👤 Total guests: " . Guest::count());
    }

    private function createRooms(): void
    {
        $rooms = [
            ['name' => 'WH1 (101)', 'type' => 'Standard', 'capacity' => 2, 'price_per_night' => 600],
            ['name' => 'WH2 (103)', 'type' => 'Standard', 'capacity' => 2, 'price_per_night' => 600],
            ['name' => 'WH3 (106)', 'type' => 'Standard', 'capacity' => 2, 'price_per_night' => 600],
            ['name' => 'WH4 (105)', 'type' => 'Standard', 'capacity' => 2, 'price_per_night' => 600],
            ['name' => 'WH5(104)',  'type' => 'Standard', 'capacity' => 2, 'price_per_night' => 600],
            ['name' => '202',       'type' => 'Standard', 'capacity' => 2, 'price_per_night' => 600],
            ['name' => '206',       'type' => 'Standard', 'capacity' => 2, 'price_per_night' => 600],
            ['name' => 'Hello H 1', 'type' => 'Deluxe',   'capacity' => 2, 'price_per_night' => 600],
            ['name' => 'Hello H 2', 'type' => 'Deluxe',   'capacity' => 3, 'price_per_night' => 600],
        ];

        $this->info("🛏️  Creating rooms...");

        foreach ($rooms as $r) {
            $room = Room::firstOrCreate(
                ['name' => $r['name']],
                array_merge($r, ['is_active' => true])
            );
            $this->roomMap[strtolower(trim($r['name']))] = $room;
        }

        $this->info("✅ " . count($rooms) . " rooms ready");
    }

    private function findRoom(string $name): ?Room
    {
        $key = strtolower(trim($name));

        // Direct match
        if (isset($this->roomMap[$key])) {
            return $this->roomMap[$key];
        }

        // Fuzzy match — remove spaces and special chars
        foreach ($this->roomMap as $mapKey => $room) {
            if (str_replace([' ', '(', ')'], '', $mapKey) === str_replace([' ', '(', ')'], '', $key)) {
                return $room;
            }
        }

        // Search in DB
        $room = Room::where('name', $name)->first();
        if ($room) {
            $this->roomMap[$key] = $room;
            return $room;
        }

        return null;
    }

    private function parseDate(string $date): ?string
    {
        // DD.MM.YYYY → YYYY-MM-DD
        if (preg_match('/^(\d{2})\.(\d{2})\.(\d{4})$/', trim($date), $m)) {
            return "{$m[3]}-{$m[2]}-{$m[1]}";
        }
        return null;
    }
}
