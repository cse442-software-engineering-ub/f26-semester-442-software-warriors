import type { RegisterFormData } from "./types";

const API_BASE = (import.meta.env.VITE_API_URL ??
  "/CSE442/2026-Fall/cse-442ab/api") as string;

export interface LoginFormData {
  email: string;
  password: string;
}

export interface LoginSuccessResponse {
  login: true;
}

export interface RegisterSuccess {
  message: string;
  user: {
    id: number;
    name: string;
    email: string;
    phone: string;
  };
}

export interface RegisterFieldErrors {
  status: number;
  errors: { [field: string]: string };
}

export interface RegisterGeneralError {
  status: number;
  error: string;
}

export type ViewingMode = "personal" | "caregiver";

export interface CaregiverPermissions {
  can_edit_medications: boolean;
  can_edit_appointments: boolean;
  can_view_medication_history: boolean;
}

export interface AccountInfo {
  viewMode: ViewingMode;
  id: number;
  name: string;
  phone: string;
  email: string;
  isCaregiver: boolean;
  relatedPersonName: string | null;
  permissions?: CaregiverPermissions | null;
}

export type AccountUpdate = Pick<AccountInfo, "name" | "phone" | "email">;
export const ACCOUNT_UPDATED_EVENT = "vitals:account-updated";

// account.php reads URL-encoded POST fields from $_POST; keep these methods and field names aligned with that contract.
async function settingsRequest<T>(
  fileName: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${API_BASE}/${fileName}`, {
    ...options,
    credentials: "include",
  });
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw {
      status: response.status,
      error:
        typeof data?.error === "string"
          ? data.error
          : "Something went wrong. Please try again later.",
      errors: data?.errors,
      // 409 from appointments.php: the appointments the chosen time is close to (#F)
      conflicts: Array.isArray(data?.conflicts) ? data.conflicts : undefined,
    };
  }

  if (data?.error || data?.errors) {
    throw {
      status: response.status,
      error:
        typeof data?.error === "string"
          ? data.error
          : "Something went wrong. Please try again later.",
      errors: data.errors,
    };
  }

  return data as T;
}

export async function getAccount(): Promise<AccountInfo> {
  return settingsRequest<AccountInfo>("account.php");
}

// Update the active view in the PHP session; only caregiver accounts can switch.
export async function setViewingMode(viewMode: ViewingMode): Promise<void> {
  await settingsRequest("view_mode.php", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ viewMode }),
  });
}

export async function updateCaregiverPermissions(
  permissions: CaregiverPermissions,
): Promise<void> {
  await settingsRequest("update_permissions.php", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(permissions),
  });
}

export async function updateAccount(
  account: AccountUpdate,
): Promise<{ message: string }> {
  const params = new URLSearchParams();
  params.append("name", account.name);
  params.append("phone", account.phone);
  params.append("email", account.email);

  return settingsRequest("account.php", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
    },
    body: params.toString(),
  });
}

export async function deleteAccount(): Promise<void> {
  await settingsRequest<{ message: string }>("account.php", {
    method: "DELETE",
  });
}

export async function changeAccountPassword(
  oldPassword: string,
  newPassword: string,
): Promise<void> {
  const params = new URLSearchParams();
  params.append("current_password", oldPassword);
  params.append("new_password", newPassword);

  await settingsRequest<{ message: string }>("account.php", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
    },
    body: params.toString(),
  });
}

export async function loginUser(
  formData: LoginFormData,
): Promise<LoginSuccessResponse> {
  const params = new URLSearchParams();
  params.append("email", formData.email.trim());
  params.append("password", formData.password);

  const response = await fetch(`${API_BASE}/login.php`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
    },
    credentials: "include",
    body: params.toString(),
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw {
      status: response.status,
      error:
        typeof data?.error === "string"
          ? data.error
          : "Something went wrong. Please try again later.",
    };
  }

  if (data?.login === true) {
    return data as LoginSuccessResponse;
  }

  throw {
    status: response.status,
    error:
      typeof data?.error === "string"
        ? data.error
        : "Something went wrong. Please try again later.",
  };
}

// Forgot Password — Step 1: Send email
export async function forgotPassword(email: string) {
  const formData = new FormData();
  formData.append("email", email);

  const res = await fetch(`${API_BASE}/forgot_password.php`, {
    method: "POST",
    body: formData,
    credentials: "include", // required — backend uses PHP sessions
  });
  return res.json();
}

// Forgot Password — Step 2: Verify OTP
export async function verifyOtp(otp: string) {
  const formData = new FormData();
  formData.append("otp", otp);

  const res = await fetch(`${API_BASE}/verify_otp.php`, {
    method: "POST",
    body: formData,
    credentials: "include", // required — session must persist
  });
  return res.json();
}

// Forgot Password — Step 3: Reset password
export async function resetPassword(password: string, confirmPassword: string) {
  const formData = new FormData();
  formData.append("password", password);
  formData.append("confirmPassword", confirmPassword);

  const res = await fetch(`${API_BASE}/reset_password.php`, {
    method: "POST",
    body: formData,
    credentials: "include", // required — backend checks session for otp_verified
  });
  return res.json();
}

export async function registerUser(
  formData: RegisterFormData,
): Promise<RegisterSuccess> {
  // The backend has no idea what "firstName"  or
  // "lastName" are, it only understands one combined
  // "name" field. This is the translation step
  // nothing on Christian form changes, this just
  // builds the shape the backend actually expects.
  const name = `${formData.firstName.trim()} ${formData.lastName.trim()}`;

  // Christian's form displays "(716) 555-1234";
  // the backend's regex only accepts digists.
  // \D means "anything that is NOT a digit",
  // replacing every non-digit character with nothing
  // leaves just the raw numbers.
  const phone = formData.phoneNumber.replace(/\D/g, "");

  // comfirmPasword is not needed by the backend, so we don't send it.
  const response = await fetch(`${API_BASE}/register.php`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name,
      email: formData.email,
      phone,
      password: formData.password,
    }),
  });

  const data = await response.json();

  if (!response.ok) {
    throw { status: response.status, ...data };
  }

  return data as RegisterSuccess;
}

// Logout (#53 backend, #56 frontend)
// 200 {"logout":true}  -> logged out
// 401                  -> there was no session anymore (already logged out), treat as done
// anything else        -> still logged in, so throw and let the button show an error
export async function logoutUser(): Promise<void> {
  const response = await fetch(`${API_BASE}/logout.php`, {
    method: "POST",
    credentials: "include", // sends the PHPSESSID cookie so the server knows which session to end
  });

  if (response.ok || response.status === 401) {
    return;
  }

  const data = await response.json().catch(() => ({}));
  throw {
    status: response.status,
    error:
      typeof data?.error === "string"
        ? data.error
        : "Couldn't log out. Please try again.",
  };
}

export interface AccountInfo {
  id: number;
  name: string;
  email: string;
  phone: string;
}

// Shape returned by homepage.php. Each section is null when the user has no data for it.
export interface BpReading {
  systolic: number;
  diastolic: number;
  status: string;
  recorded_at: string;
}

export interface Medication {
  medication_name: string;
  dosage: string;
  time: string; // already formatted by the backend, e.g. "8:00 AM"
  days: string;
}

export interface Appointment {
  doctors_name: string;
  appointment_date: string; // already formatted by the backend
  notes: string | null;
}

export interface HomepageData {
  success: true;
  bp_reading: BpReading | null;
  medications: Medication[] | null;
  next_appointment: Appointment | null;
  caregiver_info?: Pick<AccountInfo, "name" | "email" | "phone"> | null;
}

// GET homepage.php -> dashboard data (401 when not logged in)
export async function getHomepage(): Promise<HomepageData> {
  const response = await fetch(`${API_BASE}/homepage.php`, {
    credentials: "include",
  });
  const data = await response.json().catch(() => ({}));

  if (!response.ok || data?.success !== true) {
    throw {
      status: response.status,
      error:
        typeof data?.error === "string"
          ? data.error
          : typeof data?.message === "string"
            ? data.message
            : "Unable to load your homepage.",
    };
  }

  return data as HomepageData;
}

// Add a blood pressure reading (POST readings.php)
// 201 {"reading": {...}}            -> saved; status is calculated by the server
// 400 {"errors": {field: message}}  -> show each message under its box
// 401                               -> not logged in
export interface ReadingInput {
  systolic: string;
  diastolic: string;
  pulse: string;
}

export interface SavedReading {
  rid: number;
  systolic: number;
  diastolic: number;
  pulse: number;
  status: string;
  recorded_at: string;
}

export async function addReading(input: ReadingInput): Promise<SavedReading> {
  const params = new URLSearchParams();
  params.append("systolic", input.systolic.trim());
  params.append("diastolic", input.diastolic.trim());
  params.append("pulse", input.pulse.trim());

  const response = await fetch(`${API_BASE}/readings.php`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
    },
    credentials: "include",
    body: params.toString(),
  });
  const data = await response.json().catch(() => ({}));
  const reading = data?.reading ?? data;

  if (!response.ok || !reading) {
    throw {
      status: response.status,
      error:
        typeof data?.error === "string"
          ? data.error
          : "Could not save your reading. Please try again.",
      errors: data?.errors,
    };
  }
  return reading as SavedReading;
}

// Send a newly created blood pressure reading to the patient's accepted caregivers
export async function sendReading(readingId: number): Promise<void> {
  const response = await fetch(`${API_BASE}/send_reading.php`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    credentials: "include",
    body: JSON.stringify({
      reading_id: readingId,
    }),
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok || data?.success !== true) {
    throw {
      status: response.status,
      error:
        typeof data?.error === "string"
          ? data.error
          : "Reading could not be sent.",
    };
  }
}

// Edit a reading (PUT readings.php?rid=N, same fields as Add)
// 200 {"reading": {...}}            -> saved; the server recalculates the status
// 400 {"errors": {field: message}}  -> show each message under its box
// 403 caregiver, 404 not this patient's reading
export async function updateReading(
  rid: number,
  input: ReadingInput,
): Promise<SavedReading> {
  const params = new URLSearchParams();
  params.append("systolic", input.systolic.trim());
  params.append("diastolic", input.diastolic.trim());
  params.append("pulse", input.pulse.trim());

  const response = await fetch(`${API_BASE}/readings.php?rid=${rid}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
    },
    credentials: "include",
    body: params.toString(),
  });
  const data = await response.json().catch(() => ({}));

  if (!response.ok || !data?.reading) {
    throw {
      status: response.status,
      error:
        typeof data?.error === "string"
          ? data.error
          : "Could not update your reading. Please try again.",
      errors: data?.errors,
    };
  }
  return data.reading as SavedReading;
}

// Delete a reading (DELETE readings.php?rid=N) -> 200 {"deleted": true}
export async function deleteReading(rid: number): Promise<void> {
  const response = await fetch(`${API_BASE}/readings.php?rid=${rid}`, {
    method: "DELETE",
    credentials: "include",
  });
  const data = await response.json().catch(() => ({}));

  if (!response.ok || data?.deleted !== true) {
    throw {
      status: response.status,
      error:
        typeof data?.error === "string"
          ? data.error
          : "Could not remove your reading. Please try again.",
    };
  }
}

export interface JournalReading {
  rid?: number;
  systolic: number;
  diastolic: number;
  pulse?: number;
  status: string;
  date_time: string;
}

export interface JournalAverages {
  systolic: number | null;
  diastolic: number | null;
  pulse?: number | null;
}

export interface JournalData {
  last_reading: JournalReading | null;
  averages: JournalAverages | null;
  readings: JournalReading[];
  caregiver_info: Pick<AccountInfo, "name" | "email" | "phone"> | null;
}

const averageValue = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

const normalizeJournalAverages = (value: unknown): JournalAverages | null => {
  if (value === null || typeof value !== "object") return null;
  const averages = value as Record<string, unknown>;
  if (
    !("systolic" in averages) &&
    !("diastolic" in averages) &&
    !("pulse" in averages)
  ) {
    return null;
  }

  return {
    systolic: averageValue(averages.systolic),
    diastolic: averageValue(averages.diastolic),
    pulse: averageValue(averages.pulse),
  };
};

// Ranges the trend chart can ask health_journal.php for (#105).
export type JournalRange = 7 | 30 | 90;

// No range = every reading. With a range, only that many days back, and the averages cover the same days.
export async function getJournal(days?: JournalRange): Promise<JournalData> {
  const query = days === undefined ? "" : `?days=${days}`;
  const response = await fetch(`${API_BASE}/health_journal.php${query}`, {
    credentials: "include",
  });
  const data = await response.json().catch(() => ({}));
  // health_journal.php returns bp_readings/recorded_at; keep supporting older overrides too.
  const rawReadings =
    data?.bp_readings !== undefined ? data.bp_readings : data?.readings;

  if (
    !response.ok ||
    typeof data !== "object" ||
    data === null ||
    (!Array.isArray(rawReadings) && rawReadings !== null)
  ) {
    throw {
      status: response.status,
      error:
        typeof data?.error === "string"
          ? data.error
          : typeof data?.message === "string"
            ? data.message
            : "Unable to load your journal.",
    };
  }

  const readings: JournalReading[] = (rawReadings ?? []).map(
    (reading: Record<string, unknown>) => ({
      ...(reading.rid !== undefined ? { rid: Number(reading.rid) } : {}),
      systolic: Number(reading.systolic),
      diastolic: Number(reading.diastolic),
      // A reading saved without a pulse comes back as null; keep it empty instead of showing 0.
      ...(reading.pulse !== undefined && reading.pulse !== null
        ? { pulse: Number(reading.pulse) }
        : {}),
      status: String(reading.status ?? ""),
      date_time: String(reading.date_time ?? reading.recorded_at ?? ""),
    }),
  );
  const averages = normalizeJournalAverages(data.averages);
  const lastReading = data.last_reading
    ? {
        systolic: Number(data.last_reading.systolic),
        diastolic: Number(data.last_reading.diastolic),
        ...(data.last_reading.pulse !== undefined
          ? { pulse: Number(data.last_reading.pulse) }
          : {}),
        status: String(data.last_reading.status ?? ""),
        date_time: String(
          data.last_reading.date_time ?? data.last_reading.recorded_at ?? "",
        ),
      }
    : (readings[0] ?? null);

  return {
    last_reading: lastReading,
    averages,
    readings,
    caregiver_info: data?.caregiver_info ?? null,
  };
}

// One row from the medications table, as returned by GET medications.php
export interface MedicationRecord {
  mid: number;
  medication_name: string;
  dosage: string;
  time: string | null; // raw TIME value, e.g. "08:00:00"
  days: string; // comma separated weekdays, empty for as-needed medications
  status: "active" | "inactive";
  as_needed: boolean;
  taken_at: string | null; // today's taken timestamp, when the medication was taken
  taken_count?: number; // number of doses taken today, for as-needed medications
}

export interface MedicationHistoryRecord {
  medication_name: string;
  dosage: string;
  scheduled_time: string | null;
  taken_at: string;
}

export interface MedicationsResponse {
  medications: MedicationRecord[];
  history?: MedicationHistoryRecord[] | null;
}

// Fields sent when adding or editing a medication
export type MedicationInput = Omit<MedicationRecord, "mid" | "taken_at" | "taken_count" | "time"> & {
  time: string;
};

// GET medications.php -> { success: true, medications: [...] } (401 when not logged in)
export async function getMedications(): Promise<MedicationRecord[]> {
  const data = await settingsRequest<MedicationsResponse>("medications.php");
  return data.medications ?? [];
}

export async function getMedicationsWithHistory(): Promise<MedicationsResponse> {
  const data = await settingsRequest<MedicationsResponse>("medications.php");
  return {
    medications: data.medications ?? [],
    history: data.history,
  };
}

// POST medications.php (form-data) -> 201 { success: true, mid }
export async function addMedication(input: MedicationInput): Promise<number> {
  const form = new FormData();
  form.append("medication_name", input.medication_name.trim());
  form.append("dosage", input.dosage.trim());
  form.append("time", input.time);
  form.append("days", input.days);
  form.append("status", input.status);
  form.append("as_needed", input.as_needed ? "true" : "false");

  const data = await settingsRequest<{ mid: number }>("medications.php", {
    method: "POST",
    body: form,
  });
  return data.mid;
}

// PUT medications.php (raw JSON) -> { success: true }
export async function updateMedication(
  medication: Omit<MedicationRecord, "taken_at">,
): Promise<void> {
  await settingsRequest("medications.php", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(medication),
  });
}

// DELETE medications.php (raw JSON { mid }) -> { success: true }
export async function deleteMedication(mid: number): Promise<void> {
  await settingsRequest("medications.php", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mid }),
  });
}

// POST medication_taken.php (form-data) -> { success: true, taken_at }
export async function markMedicationTaken(
  mid: number,
): Promise<{ taken_at: string; taken_count?: number }> {
  const form = new FormData();
  form.append("mid", String(mid));

  const data = await settingsRequest<{ taken_at?: string; taken_count?: number }>("medication_taken.php", {
    method: "POST",
    body: form,
  });

  if (typeof data.taken_at !== "string" || !data.taken_at) {
    throw {
      status: 500,
      error: "Something went wrong. Please try again later.",
    };
  }

  return {
    taken_at: data.taken_at,
    taken_count: typeof data.taken_count === "number" ? data.taken_count : undefined,
  };
}

// ---------- Caregivers ----------
// One row from GET caregivers.php
// accepted rows have a cid; pending/rejected (expired) invitations have an iid instead
export interface CaregiverRecord {
  cid: number | null;
  iid: number | null;
  status: "accepted" | "pending" | "rejected";
  name: string;
  email: string;
  phone_number: string; // exactly 10 digits
}

// DELETE caregivers.php (raw JSON { cid } or { iid }) -> { success: true }
export async function deleteCaregiver(cid: number | null, iid: number | null, ): Promise<void> {
    const body = cid !== null ? { cid } : { iid };
    await settingsRequest("caregivers.php", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
}

// GET caregivers.php -> { success: true, caregivers: [...] }
export async function getCaregivers(): Promise<CaregiverRecord[]> {
  const data = await settingsRequest<{ caregivers?: CaregiverRecord[] }>(
    "caregivers.php",
  );
  return data.caregivers ?? [];
}

// POST caregivers.php (form-data) -> 201 { success: true, iid }; emails the invitation
export async function addCaregiver(
  input: Pick<CaregiverRecord, "name" | "email" | "phone_number">,
): Promise<number> {
  const form = new FormData();
  form.append("name", input.name.trim());
  form.append("email", input.email.trim());
  form.append("phone_number", input.phone_number);

  const data = await settingsRequest<{ iid: number }>("caregivers.php", {
    method: "POST",
    body: form,
  });
  return data.iid;
}

// PUT caregivers.php (raw JSON) -> { success: true }; only accepted caregivers (with a cid) can be edited
export async function updateCaregiver(
  cid: number,
  input: Pick<CaregiverRecord, "name" | "email" | "phone_number">,
): Promise<void> {
  await settingsRequest("caregivers.php", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      cid,
      name: input.name.trim(),
      email: input.email.trim(),
      phone_number: input.phone_number,
    }),
  });
}

// ---------- Appointments (#70 backend, #73 frontend) ----------
// One row from GET appointments.php. appointment_date is "YYYY-MM-DD HH:MM:SS".
export interface AppointmentRecord {
  aid: number;
  doctors_name: string;
  appointment_date: string;
  location: string | null;
  address: string | null;
}

// What the New Appointment popup sends (every box is text, the server checks it)
export interface AppointmentInput {
  doctor_name: string;
  month: string;
  day: string;
  year: string;
  time: string;
  location: string;
  address: string;
}

export interface AllAppointmentsResponse {
  appointments: AppointmentRecord[];
  past_appointments: AppointmentRecord[];
}

export async function getAllAppointments(): Promise<AllAppointmentsResponse> {
  const data = await settingsRequest<{
    appointments?: AppointmentRecord[];
    past_appointments?: AppointmentRecord[];
  }>("appointments.php");
  return {
    appointments: data.appointments ?? [],
    past_appointments: data.past_appointments ?? [],
  };
}

export async function getAppointmentNotes(aid: number): Promise<string | null> {
  const data = await settingsRequest<{ notes: string | null }>(
    `appointments.php?action=notes&aid=${aid}`,
  );
  if (data.notes !== null && typeof data.notes !== "string") {
    throw new Error("Invalid appointment notes response.");
  }
  return data.notes;
}

export async function saveAppointmentNotes(aid: number, notes: string): Promise<void> {
  const data = await settingsRequest<{ saved: boolean }>(
    `appointments.php?action=notes&aid=${aid}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: new URLSearchParams({ notes }).toString(),
    },
  );
  if (data.saved !== true) {
    throw new Error("Invalid appointment notes save response.");
  }
}

// GET appointments.php?from=YYYY-MM-DD&to=YYYY-MM-DD (#132): every appointment on those days,
// past or upcoming, soonest first. The calendar uses it for its dots (#133).
export async function getAppointmentsInRange(
  from: string,
  to: string,
): Promise<AppointmentRecord[]> {
  const data = await settingsRequest<{ appointments?: AppointmentRecord[] }>(
    `appointments.php?from=${from}&to=${to}`,
  );
  return data.appointments ?? [];
}

// GET appointments.php?year=YYYY (#135): which months of that year have appointments, and the
// first and last year with any appointment (null when there are none). For the calendar's
// Month/Year dropdowns (#136).
export type AppointmentMonths = {
  year: number;
  months: number[];
  first_year: number | null;
  last_year: number | null;
};

export async function getAppointmentMonths(
  year: number,
): Promise<AppointmentMonths> {
  return settingsRequest<AppointmentMonths>(`appointments.php?year=${year}`);
}

// POST appointments.php (form fields)
// 201 { appointment: {...} }          -> saved, returns the new row
// 400 { errors: { field: message } }  -> show each message under its box
// 409 from POST/PUT appointments.php (#B): an exact duplicate has only "error"; an overlap
// also lists the appointments it clashes with. Sending confirmOverlap saves it anyway.
export type AppointmentConflict = {
  aid: number;
  doctors_name: string;
  appointment_date: string;
  location: string | null;
};

export async function addAppointment(
  input: AppointmentInput,
  confirmOverlap = false,
): Promise<AppointmentRecord> {
  //const params = new URLSearchParams();
  //for (const [key, value] of Object.entries(input)) {
  //  params.append(key, value.trim());
  //}

  const data = await settingsRequest<{ appointment: AppointmentRecord }>(
    "appointments.php",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
      },
      //body: params.toString(),
      body: appointmentFormBody(input, confirmOverlap),
    },
  );
  return data.appointment;
}

// PUT appointments.php?aid=N (same form fields as POST) (#89 backend, #90 frontend)
// 200 { appointment: {...} }          -> saved, returns the updated row (same aid)
// 400 { errors: { field: message } }  -> show each message under its box
// 404                                 -> not yours, or already removed
export async function updateAppointment(
  aid: number,
  input: AppointmentInput,
  confirmOverlap = false,
): Promise<AppointmentRecord> {
  const data = await settingsRequest<{ appointment: AppointmentRecord }>(
    `appointments.php?aid=${aid}`,
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
      },
      body: appointmentFormBody(input, confirmOverlap),
    },
  );
  return data.appointment;
}

// The 7 popup boxes as "doctor_name=...&month=..." (trimmed), for POST and PUT
function appointmentFormBody(
  input: AppointmentInput,
  confirmOverlap = false,
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) {
    params.append(key, value.trim());
  }
  // "Add Anyway" / "Save Anyway" after an overlap warning (#B)
  if (confirmOverlap) params.append("confirm_overlap", "1");
  return params.toString();
}
// DELETE appointments.php?aid=N -> 200 { deleted: true }, 404 when it is not yours or not found
export async function removeAppointment(aid: number): Promise<void> {
  await settingsRequest<{ deleted: true }>(`appointments.php?aid=${aid}`, {
    method: "DELETE",
  });
}

// Notification preferences (notifications.php)
// GET -> { email_notifications: 0|1, message_frequency: string, frequency_options: {...} }
export interface NotificationPreferences {
  emailNotifications: boolean;
  messageFrequency: string;
}

export async function getNotificationPreferences(): Promise<NotificationPreferences> {
  const data = await settingsRequest<{
    email_notifications?: number | boolean;
    message_frequency?: string;
  }>("notifications.php");

  return {
    emailNotifications: Boolean(Number(data.email_notifications)),
    messageFrequency: data.message_frequency ?? "none",
  };
}

export async function updateNotificationPreferences(
  prefs: NotificationPreferences,
): Promise<void> {
  await settingsRequest("notifications.php", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
    },
    body: new URLSearchParams({
      email_notifications: prefs.emailNotifications ? "1" : "0",
      message_frequency: prefs.messageFrequency,
    }).toString(),
  });
}