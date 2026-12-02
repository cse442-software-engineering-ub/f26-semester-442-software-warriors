import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, SubmitEvent } from "react";
import { addAppointment, updateAppointment } from "../api";
import type {
  AppointmentConflict,
  AppointmentInput,
  AppointmentRecord,
} from "../api";
import {
  formatClock,
  formatTimeForInput,
  parseAppointmentDate,
} from "../appointmentDates";

// The blue appointment popup from Figma, used two ways:
//   no `appointment` prop -> "New Appointment", empty boxes, POST    (#73)
//   `appointment` given   -> "Edit Appointment", filled boxes, PUT   (#90)
// The server checks the date and future appointment rules and returns field errors.
// #F: when the time is close to another appointment, the server answers 409 with the clashes.
// The popup stays open with a warning and "Change Time" / "Add Anyway" ("Save Anyway" when
// editing). An exact duplicate only shows "You already have this appointment."

type FieldErrors = Partial<
  Record<"doctor_name" | "date" | "time" | "location" | "address", string>
>;

interface AddAppointmentModalProps {
  appointment?: AppointmentRecord; // the one being edited; leave out to add a new one
  onClose: () => void;
  onSaved: (appointment: AppointmentRecord) => void;
  onUnauthorized: () => void;
}

const emptyForm: AppointmentInput = {
  doctor_name: "",
  month: "",
  day: "",
  year: "",
  time: "",
  location: "",
  address: "",
};

// The saved appointment as popup boxes: "2026-12-15 10:30:00" -> 12 / 15 / 2026 / "10:30 AM"
const formFromAppointment = (
  appointment: AppointmentRecord,
): AppointmentInput => {
  const date = parseAppointmentDate(appointment.appointment_date);
  return {
    doctor_name: appointment.doctors_name,
    month: String(date.getMonth() + 1),
    day: String(date.getDate()),
    year: String(date.getFullYear()),
    time: formatTimeForInput(date),
    location: appointment.location ?? "",
    address: appointment.address ?? "",
  };
};

// -> "Dr. Overlap One – 10:00 AM on Wednesday, December 16"
const describeConflict = (conflict: AppointmentConflict) => {
  const date = parseAppointmentDate(conflict.appointment_date);
  const day = date.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  return `${conflict.doctors_name} – ${formatClock(date)} on ${day}`;
};

// Changing any of these after a warning makes the warning out of date
const dateTimeFields = new Set(["month", "day", "year", "time"]);
const lengthLimits = {
  doctor_name: { limit: 100, label: "Doctor name", errorField: "doctor_name" },
  month: { limit: 2, label: "Month", errorField: "date" },
  day: { limit: 2, label: "Day", errorField: "date" },
  year: { limit: 4, label: "Year", errorField: "date" },
  location: { limit: 100, label: "Location", errorField: "location" },
  address: { limit: 255, label: "Address", errorField: "address" },
} as const;
const timeErrorMessage = "Please enter a valid time for the 12h clock, like 10:00 AM.";

const formatTime = (time: string) => {
  const [hours, minutes] = time.split(":");
  const hour = Number(hours);
  const period = hour >= 12 ? "PM" : "AM";
  return `${hour % 12 || 12}:${minutes} ${period}`;
};

const parseTime = (text: string) => {
  const match = text.trim().match(/^(\d{1,2}):?(\d{2})\s*([a-z]*)$/i);
  if (!match) return null;

  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const letters = match[3];
  if (minute > 59) return null;

  if (letters || (hour >= 1 && hour <= 12)) {
    if (hour < 1 || hour > 12) return null;
    const isPm = letters.toLowerCase().startsWith("p");
    hour = (hour % 12) + (isPm ? 12 : 0);
  } else if (hour > 23) {
    return null;
  }

  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00`;
};

const formatTimeTyping = (raw: string, isDeleting: boolean) => {
  const letters = raw.replace(/[^a-z]/gi, "").toUpperCase();
  let hour = "";
  let minute = "";

  const colonIndex = raw.indexOf(":");
  if (colonIndex >= 0) {
    hour = raw.slice(0, colonIndex).replace(/\D/g, "");
    minute = raw.slice(colonIndex + 1).replace(/\D/g, "");
  } else {
    const digits = raw.replace(/\D/g, "");
    const twoDigitHour = digits[0] === "0" || (digits[0] === "1" && digits[1] >= "0" && digits[1] <= "2");
    hour = digits.slice(0, twoDigitHour ? 2 : 1);
    minute = digits.slice(hour.length);
  }

  if (hour.length > 2 || minute.length > 2) return null;
  if (hour.length === 2 && (Number(hour) < 1 || Number(hour) > 12)) return null;
  if (hour === "" && (minute !== "" || letters !== "")) return null;
  if (minute !== "" && Number(minute[0]) > 5) return null;
  if (hour.length === 1 && hour !== "0" && minute === "" && raw.includes(":") && Number(hour) < 1) return null;
  if (letters !== "" && minute.length < 2) return null;
  if (letters !== "" && !/^(A|P|AM|PM)$/.test(letters)) return null;

  const hourIsComplete = hour.length === 2 || (hour.length === 1 && hour !== "0" && hour !== "1");
  let text = hour;
  if (minute !== "" || raw.includes(":") || hourIsComplete) text += ":" + minute;
  if (letters !== "") text += " " + letters;
  if (isDeleting) text = text.replace(/[: ]+$/, "");
  return text;
};

const AddAppointmentModal = ({
  appointment,
  onClose,
  onSaved,
  onUnauthorized,
}: AddAppointmentModalProps) => {
  // const [form, setForm] = useState<AppointmentInput>(emptyForm);
  const isEditing = appointment !== undefined;
  // Starts filled in when editing, empty when adding (only read when the popup opens)
  const [form, setForm] = useState<AppointmentInput>(() =>
    appointment ? formFromAppointment(appointment) : emptyForm,
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [generalError, setGeneralError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  // The appointments the chosen time is close to, or null when there is no warning
  const [conflicts, setConflicts] = useState<AppointmentConflict[] | null>(
    null,
  );
  const doctorInput = useRef<HTMLInputElement>(null);
  const timeInput = useRef<HTMLInputElement>(null);
  const anywayButton = useRef<HTMLButtonElement>(null);

  // When the warning appears, put the keyboard on "Add Anyway" so Enter confirms it
  useEffect(() => {
    if (conflicts) anywayButton.current?.focus();
  }, [conflicts]);

  // Cursor starts in DOCTOR NAME (runs once, when the popup opens)
  useEffect(() => {
    doctorInput.current?.focus();
  }, []);

  // Escape closes the popup without saving
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  // One handler for every box: the input's name is the field to update
  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const { name, value } = event.target;
    if (name === "time") {
      const formatted = formatTimeTyping(value, value.length < form.time.length);
      if (formatted === null) {
        setErrors((current) => ({ ...current, time: timeErrorMessage }));
        return;
      }
      setForm((current) => ({ ...current, time: formatted }));
      setErrors((current) => ({ ...current, time: undefined }));
    } else if (name in lengthLimits) {
      const { limit, label, errorField } = lengthLimits[name as keyof typeof lengthLimits];
      const characters = Array.from(value);
      setForm((current) => ({ ...current, [name]: characters.slice(0, limit).join("") }));
      setErrors((current) => ({
        ...current,
        [errorField]: characters.length > limit ? `${label} cannot be longer than ${limit} characters.` : undefined,
      }));
    }
    if (dateTimeFields.has(name)) setConflicts(null);
  };

  // "Change Time": hide the warning, keep everything typed, go to TIME
  const changeTime = () => {
    setConflicts(null);
    timeInput.current?.focus();
  };

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    void save(false);
  };

  // confirmOverlap = true is "Add Anyway" / "Save Anyway"
  const save = async (confirmOverlap: boolean) => {

    const missing: FieldErrors = {};
    if (!form.doctor_name.trim())
      missing.doctor_name = "Doctor name is required.";
    else if (Array.from(form.doctor_name).length > lengthLimits.doctor_name.limit)
      missing.doctor_name = `Doctor name cannot be longer than ${lengthLimits.doctor_name.limit} characters.`;
    if (Array.from(form.location).length > lengthLimits.location.limit)
      missing.location = `Location cannot be longer than ${lengthLimits.location.limit} characters.`;
    if (Array.from(form.address).length > lengthLimits.address.limit)
      missing.address = `Address cannot be longer than ${lengthLimits.address.limit} characters.`;
    if (!form.month.trim() || !form.day.trim() || !form.year.trim())
      missing.date = "Month, day and year are required.";
    const parsedTime = parseTime(form.time);
    if (!form.time.trim()) missing.time = "Time is required.";
    else if (!parsedTime) missing.time = timeErrorMessage;
    setErrors(missing);
    setGeneralError("");
    setConflicts(null);
    if (Object.keys(missing).length > 0 || !parsedTime) return;

    setIsSaving(true);
    try {
      const appointmentForm = { ...form, time: formatTime(parsedTime) };
      const saved = appointment
        ? await updateAppointment(appointment.aid, appointmentForm, confirmOverlap)
        : await addAppointment(appointmentForm, confirmOverlap);
      onSaved(saved);
    } catch (error: unknown) {
      const err = error as {
        status?: number;
        error?: string;
        errors?: FieldErrors;
        conflicts?: AppointmentConflict[];
      };
      if (err?.status === 401) {
        onUnauthorized();
        return;
      }
      if (err?.status === 409 && err.conflicts?.length) {
        setConflicts(err.conflicts); // overlap: warn, let the user decide
        return;
      }
      if (err?.errors) {
        setErrors(err.errors); // 400: one message per box
      } else {
        setGeneralError(
          err?.error || "Couldn't save the appointment. Please try again.",
        );
      }
    } finally {
      setIsSaving(false);
    }
  };

  const fieldError = (field: keyof FieldErrors) =>
    errors[field] && (
      <p
        className="appointments-modal-error"
        id={`appointment-${field}-error`}
        role="alert"
      >
        {errors[field]}
      </p>
    );

  return (
    <div
      className="appointments-modal-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        className="appointments-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="appointment-modal-title"
      >
        <button
          className="appointments-modal-close"
          type="button"
          aria-label="Close dialog"
          onClick={onClose}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="m5 5 14 14M19 5 5 19" />
          </svg>
        </button>
        <h2 id="appointment-modal-title">
          {isEditing ? "Edit Appointment" : "New Appointment"}
        </h2>

        <form
          className="appointments-modal-form"
          onSubmit={handleSubmit}
          noValidate
        >
          <label className="appointments-modal-field">
            <span>DOCTOR NAME</span>
            <input
              ref={doctorInput}
              name="doctor_name"
              type="text"
              placeholder="Dr. Mike Hart"
              value={form.doctor_name}
              onChange={handleChange}
              aria-invalid={Boolean(errors.doctor_name)}
              aria-describedby={errors.doctor_name ? "appointment-doctor_name-error" : undefined}
            />
            {fieldError("doctor_name")}
          </label>

          <fieldset className="appointments-modal-date">
            <legend className="appointments-visually-hidden">Date</legend>
            <label className="appointments-modal-field">
              <span>MONTH</span>
              <input
                name="month"
                type="text"
                inputMode="numeric"
                placeholder="MM"
                value={form.month}
                onChange={handleChange}
                aria-invalid={Boolean(errors.date)}
                aria-describedby={errors.date ? "appointment-date-error" : undefined}
              />
            </label>
            <label className="appointments-modal-field">
              <span>DAY</span>
              <input
                name="day"
                type="text"
                inputMode="numeric"
                placeholder="DD"
                value={form.day}
                onChange={handleChange}
                aria-invalid={Boolean(errors.date)}
                aria-describedby={errors.date ? "appointment-date-error" : undefined}
              />
            </label>
            <label className="appointments-modal-field">
              <span>YEAR</span>
              <input
                name="year"
                type="text"
                inputMode="numeric"
                placeholder="YYYY"
                value={form.year}
                onChange={handleChange}
                aria-invalid={Boolean(errors.date)}
                aria-describedby={errors.date ? "appointment-date-error" : undefined}
              />
            </label>
          </fieldset>
          {fieldError("date")}

          <label className="appointments-modal-field">
            <span>TIME</span>
            <input
              ref={timeInput}
              name="time"
              type="text"
              placeholder="10:30 AM"
              value={form.time}
              onChange={handleChange}
              onBlur={() => {
                const parsedTime = parseTime(form.time);
                if (parsedTime) setForm((current) => ({ ...current, time: formatTime(parsedTime) }));
              }}
              aria-invalid={Boolean(errors.time)}
              aria-describedby={errors.time ? "appointment-time-error" : undefined}
            />
            {fieldError("time")}
          </label>

          <label className="appointments-modal-field">
            <span>LOCATION</span>
            <input
              name="location"
              type="text"
              placeholder="The Heart Clinic"
              value={form.location}
              onChange={handleChange}
              aria-invalid={Boolean(errors.location)}
              aria-describedby={errors.location ? "appointment-location-error" : undefined}
            />
            {fieldError("location")}
          </label>

          <label className="appointments-modal-field">
            <span>ADDRESS</span>
            <input
              name="address"
              type="text"
              placeholder="100 Medical Center Pkwy, Cityville"
              value={form.address}
              onChange={handleChange}
              aria-invalid={Boolean(errors.address)}
              aria-describedby={errors.address ? "appointment-address-error" : undefined}
            />
            {fieldError("address")}
          </label>

          <div className="appointments-modal-actions">
            {generalError && (
              <p className="appointments-modal-error" role="alert">
                {generalError}
              </p>
            )}
            {conflicts ? (
              <div className="appointments-modal-warning" role="alert">
                <p>This time is close to another appointment:</p>
                <ul>
                  {conflicts.map((conflict) => (
                    <li key={conflict.aid}>{describeConflict(conflict)}</li>
                  ))}
                </ul>
                <div className="appointments-modal-warning-actions">
                  <button
                    className="appointments-modal-change"
                    type="button"
                    onClick={changeTime}
                    disabled={isSaving}
                  >
                    Change Time
                  </button>
                  <button
                    ref={anywayButton}
                    className="appointments-modal-submit"
                    type="button"
                    onClick={() => void save(true)}
                    disabled={isSaving}
                  >
                    {isSaving
                      ? "Saving..."
                      : isEditing
                        ? "Save Anyway"
                        : "Add Anyway"}
                  </button>
                </div>
              </div>
            ) : (
              <button
                className="appointments-modal-submit"
                type="submit"
                disabled={isSaving}
              >
                {isSaving ? (
                  "Saving..."
                ) : isEditing ? (
                  "Save Changes"
                ) : (
                  <>
                    <span aria-hidden="true">+</span> Add Appointment
                  </>
                )}
              </button>
            )}
          </div>
        </form>
      </section>
    </div>
  );
};

export default AddAppointmentModal;
