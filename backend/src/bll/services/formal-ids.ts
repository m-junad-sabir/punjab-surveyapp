import { EntityManager } from 'typeorm';

interface UnitCodeRow {
  unit_code: string | null;
  mapped_district_id: number | null;
  short_code: string | null;
  district_name: string | null;
  psic_code: string | null;
  psic_class_text: string | null;
}

export interface AssignedUnitCode {
  unit_code: string | null;
  unit_code_pending_reason: string | null;
}

export async function assignUnitCode(
  manager: EntityManager,
  unitId: string,
): Promise<AssignedUnitCode> {
  const rows: UnitCodeRow[] = await manager.query(
    `SELECT unit.unit_code, district.id AS mapped_district_id,
            district.short_code, unit.district_name,
            psic.code AS psic_code, unit.psic_class_text
       FROM industrial_units unit
       LEFT JOIN LATERAL (
         SELECT candidate.id, candidate.short_code
           FROM districts candidate
          WHERE candidate.id = unit.district_id
             OR (unit.district_id IS NULL
                 AND lower(btrim(candidate.name)) = lower(btrim(unit.district_name)))
          ORDER BY CASE WHEN candidate.id = unit.district_id THEN 0 ELSE 1 END
          LIMIT 1
       ) district ON true
       LEFT JOIN psic_classes psic ON psic.id = unit.psic_class_id
      WHERE unit.id = $1
      FOR UPDATE OF unit`,
    [unitId],
  );
  const unit = rows[0];
  if (!unit) throw new Error('The industrial unit could not be found while assigning its formal ID.');
  if (unit.unit_code) return { unit_code: unit.unit_code, unit_code_pending_reason: null };
  if (unit.mapped_district_id == null || !unit.short_code?.trim()) {
    const districtName = unit.district_name?.trim() || 'the selected district';
    return {
      unit_code: null,
      unit_code_pending_reason: `No district short code is configured for ${districtName}.`,
    };
  }

  const psicDigits = (unit.psic_code || unit.psic_class_text || '').replace(/\D/g, '') || '0000';
  if (psicDigits.length > 6) {
    throw new Error('The PSIC code cannot be represented in the formal unit ID.');
  }

  const numbers: Array<{ sequence_no: string }> = await manager.query(
    `SELECT nextval('industrial_unit_code_seq') AS sequence_no`,
  );
  if (!numbers[0]) throw new Error('The Punjab unit-code sequence could not be advanced.');

  const unitCode = `PIU_${psicDigits}_${unit.short_code.trim()}_${numbers[0].sequence_no.padStart(5, '0')}`;
  const updated: Array<{ unit_code: string }> = await manager.query(
    `WITH assigned AS (
       UPDATE industrial_units SET unit_code = $2 WHERE id = $1 AND unit_code IS NULL
       RETURNING unit_code
     )
     SELECT unit_code FROM assigned`,
    [unitId, unitCode],
  );
  if (!updated[0]) throw new Error('The industrial unit formal ID could not be saved.');
  return { unit_code: updated[0].unit_code, unit_code_pending_reason: null };
}

export async function assignResponseCode(
  manager: EntityManager,
  existingCode?: string | null,
): Promise<string> {
  if (existingCode) return existingCode;
  const rows: Array<{ sequence_no: number | string }> = await manager.query(
    `SELECT nextval('survey_response_code_seq') AS sequence_no`,
  );
  if (!rows[0]) throw new Error('The survey response-code sequence could not be advanced.');
  return `PIS_${String(rows[0].sequence_no).padStart(5, '0')}`;
}
