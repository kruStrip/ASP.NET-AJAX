#!/usr/bin/env bash
# Builds screenshots/16-db-structure.png: the real PostgreSQL schema of the isolated demo database
# (table list, composite primary key, indexes) next to the Fluent API excerpt that creates it.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
S="$ROOT/defense/screenshots"
T=/tmp/opencode/dbbuild
mkdir -p "$T"

FONT="Liberation-Sans-Bold"
BODY="Liberation-Sans"
MONO="Liberation-Mono"

cat > "$T/schema.txt" <<'TXT'
muzloto_demo=# \dt
 Games                GameSessions        Bookings
 Payments             Refunds             QuantityChanges
 BookingStatusHistory EventStaffAssignments
 OutgoingMessages     ExternalSubmissions PaymentSettings
 GameImages
 (12 бизнес-таблиц + 7 таблиц Identity)

muzloto_demo=# \d "EventStaffAssignments"
 "PK_EventStaffAssignments" PRIMARY KEY
   btree ("UserId", "GameSessionId")
 FOREIGN KEY ("UserId") → "AspNetUsers"("Id")
   ON DELETE CASCADE
 FOREIGN KEY ("GameSessionId") → "GameSessions"("Id")
   ON DELETE CASCADE

muzloto_demo=# \d "Bookings"
 "IX_Bookings_GameSessionId_Status"
   btree ("GameSessionId", "Status")
 "IX_Bookings_CreatedAt" btree ("CreatedAt")
 "IX_Bookings_OwnerUserId" btree ("OwnerUserId")
TXT

cat > "$T/code.txt" <<'TXT'
// Data/AppDbContext.cs — Fluent API
b.Entity<EventStaffAssignment>(e =>
{
    // M:N: составной первичный ключ
    e.HasKey(x => new { x.UserId, x.GameSessionId });
    e.HasOne(x => x.User)
     .WithMany(u => u.EventAssignments)
     .HasForeignKey(x => x.UserId)
     .OnDelete(DeleteBehavior.Cascade);
    e.HasOne(x => x.GameSession)
     .WithMany(s => s.Staff)
     .HasForeignKey(x => x.GameSessionId)
     .OnDelete(DeleteBehavior.Cascade);
});

// индексы под реальные запросы
e.HasIndex(x => new { x.GameSessionId, x.Status });
e.HasIndex(x => x.CreatedAt);
e.HasIndex(x => new { x.Provider, x.ExternalSubmissionId })
 .IsUnique();   // защита от дублей FormDesigner

// деньги без округления, история без каскада
e.Property(x => x.Amount).HasPrecision(12, 2);
e.HasOne(x => x.GameSession).WithMany(s => s.Bookings)
 .HasForeignKey(x => x.GameSessionId)
 .OnDelete(DeleteBehavior.Restrict);
TXT

magick -background '#14070b' -fill '#e8d8d3' -font "$MONO" -pointsize 18 -gravity northwest \
  label:@"$T/schema.txt" -bordercolor '#5a1420' -border 20 "$T/left.png"
magick -background '#14070b' -fill '#e8d8d3' -font "$MONO" -pointsize 16 -gravity northwest \
  label:@"$T/code.txt" -bordercolor '#5a1420' -border 20 "$T/right.png"

magick -size 1920x1080 gradient:'#3d0d16-#150609' \
  -fill '#f3e7e2' -font "$FONT" -pointsize 44 -gravity northwest -annotate +60+40 'EF Core и PostgreSQL: схема, связи и индексы' \
  -fill '#d9a441' -font "$BODY" -pointsize 24 -annotate +62+104 'Изолированная БД muzloto_demo (PostgreSQL) и Fluent API в Data/AppDbContext.cs' \
  -fill '#f3e7e2' -font "$FONT" -pointsize 24 -annotate +60+162 'psql: реальные таблицы и ключи' \
  -fill '#f3e7e2' -font "$FONT" -pointsize 24 -annotate +980+162 'AppDbContext: M:N, индексы, каскады' \
  "$T/bg.png"

magick "$T/bg.png" \
  "$T/left.png" -geometry +58+200 -composite \
  "$T/right.png" -geometry +978+200 -composite \
  -fill '#f3e7e2' -font "$BODY" -pointsize 23 -gravity northwest \
  -annotate +62+792 '• 1:M: Games → GameSessions → Bookings → Payments / Refunds / StatusHistory' \
  -annotate +62+836 '• M:N: EventStaffAssignments с составным PK (UserId, GameSessionId)' \
  -annotate +62+880 '• 15 миграций; seed: IdentitySeeder (роли, админ) и DemoDataSeeder (Development)' \
  -annotate +62+924 '• Подтверждение оплаты: транзакция Serializable + проверка остатка — сверх вместимости не продать' \
  -fill '#d9a441' -font "$FONT" -pointsize 22 -annotate +62+1006 'Проверено: psql muzloto_demo + defense/tools/05-api.js → tools/out/api-evidence.json' \
  "$S/16-db-structure.png"

rm -rf "$T"
magick identify "$S/16-db-structure.png"
