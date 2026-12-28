'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import {
  Check,
  Clock3,
  FileSearch,
  HeartHandshake,
  Shield,
  ShieldCheck,
} from 'lucide-react';
import styles from './insurance-landing.module.css';

type TimeSlot = 'morning' | 'noon' | 'evening';

const TIME_SLOTS: { key: TimeSlot; label: string; hours: string }[] = [
  { key: 'morning', label: 'בוקר', hours: '09:00 – 12:00' },
  { key: 'noon', label: 'צהריים', hours: '12:00 – 17:00' },
  { key: 'evening', label: 'ערב', hours: '17:00 – 20:00' },
];

const COVERAGES = [
  {
    icon: Shield,
    title: 'כיסוי לפי הצורך',
    body: 'חיים, בריאות, סיעוד, רכב, דירה ועסק. מתחילים ממה שחשוב לכם לכסות.',
  },
  {
    icon: FileSearch,
    title: 'בדיקה של מה שכבר קיים',
    body: 'עוברים על הפוליסות הנוכחיות, מחפשים כפל ביטוח ופערים, ורק אחר כך מדברים על שינוי.',
  },
  {
    icon: HeartHandshake,
    title: 'ליווי אישי ורגוע',
    body: 'סוכן מוסמך מסביר בשפה פשוטה, עונה על שאלות, ונשאר זמין גם אחרי שהכיסוי נסגר.',
  },
  {
    icon: ShieldCheck,
    title: 'החלטה בלי לחץ',
    body: 'אין חובה להחליט בשיחה הראשונה. מקבלים הסבר ברור, ולוקחים את הזמן שצריך.',
  },
];

const HEBREW_TEXT = /[\u0590-\u05FF]/;

const ISSUE_FIELD_MESSAGES: Record<string, string> = {
  fullName: 'נא לבדוק את השם המלא',
  phone: 'נא לבדוק את מספר הטלפון',
  email: 'נא לבדוק את כתובת האימייל',
  notes: 'נא לקצר את ההערה',
  preferredTime: 'נא לבחור שעה מועדפת לפנייה',
  consent: 'נא לאשר את תנאי השימוש לפני שליחה',
};

function hebrewSubmitError(body: { error?: unknown; issues?: unknown }) {
  const issues = Array.isArray(body.issues) ? body.issues : [];
  const first = issues.find(
    (issue): issue is { message?: unknown; path?: unknown } => Boolean(issue) && typeof issue === 'object',
  );
  if (typeof first?.message === 'string' && HEBREW_TEXT.test(first.message)) {
    return first.message;
  }
  const field = Array.isArray(first?.path) && typeof first.path[0] === 'string' ? first.path[0] : null;
  if (field && ISSUE_FIELD_MESSAGES[field]) {
    return ISSUE_FIELD_MESSAGES[field];
  }
  if (typeof body.error === 'string' && HEBREW_TEXT.test(body.error)) {
    return body.error;
  }
  return 'אירעה שגיאה. נסו שוב.';
}

const STEPS = [
  {
    title: 'משאירים פרטים',
    body: 'שם, טלפון ושעה שנוחה לכם. זה מספיק כדי להתחיל.',
  },
  {
    title: 'מדברים על הצרכים',
    body: 'בשיחה קצרה מבינים מה חשוב לכם לכסות, ומה כבר קיים אצלכם.',
  },
  {
    title: 'מקבלים הסבר ברור',
    body: 'אם יש התאמה, מציגים אפשרויות מול יצרנים מורשים. ההחלטה נשארת אצלכם.',
  },
];

export default function InsuranceLandingPage() {
  const [form, setForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    preferredTime: '' as '' | TimeSlot,
    notes: '',
    consent: false,
  });
  const [utm, setUtm] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const captured: Record<string, string> = {};
    for (const key of ['source', 'medium', 'campaign', 'term', 'content']) {
      const val = params.get(`utm_${key}`);
      if (val) captured[key] = val.slice(0, 60);
    }
    setUtm(captured);
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (form.fullName.trim().length < 2) {
      setError('נא להזין שם מלא');
      return;
    }
    if (form.fullName.trim().length > 80) {
      setError('השם ארוך מדי');
      return;
    }
    if (form.phone.trim().length < 7 || !/^[+\d\s\-()]+$/.test(form.phone.trim())) {
      setError('נא להזין מספר טלפון תקין');
      return;
    }
    if (form.phone.trim().length > 25) {
      setError('מספר הטלפון ארוך מדי');
      return;
    }
    const email = form.email.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('נא להזין כתובת אימייל תקינה');
      return;
    }
    if (email.length > 120) {
      setError('כתובת האימייל ארוכה מדי');
      return;
    }
    if (form.notes.trim().length > 800) {
      setError('ההערה ארוכה מדי');
      return;
    }
    if (!form.preferredTime) {
      setError('נא לבחור שעה מועדפת לפנייה');
      return;
    }
    if (!form.consent) {
      setError('נא לאשר את תנאי השימוש לפני שליחה');
      return;
    }
    setSubmitting(true);
    try {
      const referrer = typeof document !== 'undefined' ? document.referrer.slice(0, 300) : undefined;
      const res = await fetch('/api/landing/real-estate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: form.fullName,
          phone: form.phone,
          email: form.email || undefined,
          preferredTime: form.preferredTime,
          notes: form.notes || undefined,
          campaignType: 'insurance',
          source: 'insurance-landing',
          referrer,
          utm,
          consent: true,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(hebrewSubmitError(body ?? {}));
        return;
      }
      setSuccess(true);
    } catch {
      setError('שגיאת רשת. בדקו את החיבור ונסו שוב.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className={styles.page}>
      <div className={styles.backdrop} aria-hidden="true">
        <Image
          src="/landing/family-sunrise-horizon.jpg"
          alt=""
          fill
          priority
          sizes="100vw"
          className={styles.backdropPhoto}
        />
        <div className={styles.veil} />
      </div>

      <a className={styles.skip} href="#contact-form">
        דילוג לטופס הפנייה
      </a>

      <section className={styles.hero}>
        <div className={styles.nav}>
          <a className={styles.brand} href="/landing/insurance">
            <span className={styles.brandMark} aria-hidden="true">
              <Shield size={18} />
            </span>
            Assurance · ביטוח
          </a>
          <p className={styles.navNote}>שיחה אישית, בזמן שנוח לכם</p>
        </div>

        <div className={styles.heroGrid}>
          <div>
            <p className={styles.kicker}>ליווי ביטוחי אישי</p>
            <h1>שיחה רגועה על הביטוח שלכם</h1>
            <p className={styles.lead}>
              נעזור לכם להבין מה כבר מכוסה, איפה יש פער, ואיזה כיסוי באמת מתאים.
              השאירו פרטים, ונחזור אליכם בזמן שבחרתם — בלי לחץ ובלי התחייבות.
            </p>

            <div className={styles.promises}>
              <div className={styles.promise}>
                <span className={styles.promiseIcon} aria-hidden="true">
                  <Check size={16} />
                </span>
                <span>סוכן מוסמך חוזר אליכם לשיחה אישית.</span>
              </div>
              <div className={styles.promise}>
                <span className={styles.promiseIcon} aria-hidden="true">
                  <Check size={16} />
                </span>
                <span>בודקים קודם את הכיסוי הקיים, ורק אחר כך מדברים על שינוי.</span>
              </div>
              <div className={styles.promise}>
                <span className={styles.promiseIcon} aria-hidden="true">
                  <Clock3 size={16} />
                </span>
                <span>הפנייה נענית בימי עסקים, בשעה שביקשתם.</span>
              </div>
            </div>

            <a className={styles.heroCta} href="#contact-form">
              להשאיר פרטים לשיחה
            </a>
          </div>

          <FormCard
            form={form}
            setForm={setForm}
            submit={submit}
            submitting={submitting}
            success={success}
            error={error}
          />
        </div>
      </section>

      <section className={styles.section}>
        <h2>איך אנחנו עובדים</h2>
        <p className={styles.sectionLead}>
          ביטוח הוא החלטה אישית. התהליך בנוי כך שתוכלו להבין, לשאול, ולהחליט בקצב שלכם.
        </p>
        <div className={styles.grid4}>
          {COVERAGES.map((item) => {
            const Icon = item.icon;
            return (
              <article key={item.title} className={styles.tile}>
                <div className={styles.tileIcon} aria-hidden="true">
                  <Icon size={20} />
                </div>
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </article>
            );
          })}
        </div>
      </section>

      <section className={styles.section}>
        <h2>שלושה צעדים פשוטים</h2>
        <p className={styles.sectionLead}>
          בלי טפסים ארוכים ובלי התחייבות מראש. מתחילים בשיחה, וממשיכים רק אם זה מתאים.
        </p>
        <div className={styles.grid3}>
          {STEPS.map((step, index) => (
            <article key={step.title} className={styles.tile}>
              <div className={styles.stepIndex}>שלב {index + 1}</div>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className={styles.close}>
        <div className={styles.closeCard}>
          <div>
            <h2>אפשר להתחיל בשיחה קצרה</h2>
            <p>השאירו פרטים, ונחזור אליכם בזמן שנוח. אין צורך להחליט עכשיו.</p>
          </div>
          <a className={styles.closeCta} href="#contact-form">
            חזרה לטופס
          </a>
        </div>
      </section>

      <footer className={styles.footer}>
        © {new Date().getFullYear()} Assurance · הפנייה אינה ייעוץ ביטוחי. נחזור אליכם תוך יום עסקים אחד.
      </footer>
    </main>
  );
}

function FormCard({
  form,
  setForm,
  submit,
  submitting,
  success,
  error,
}: {
  form: {
    fullName: string;
    phone: string;
    email: string;
    preferredTime: '' | TimeSlot;
    notes: string;
    consent: boolean;
  };
  setForm: React.Dispatch<React.SetStateAction<typeof form>>;
  submit: (e: React.FormEvent) => void;
  submitting: boolean;
  success: boolean;
  error: string | null;
}) {
  if (success) {
    return (
      <div id="contact-form" className={styles.card}>
        <div className={styles.success}>
          <div className={styles.successMark} aria-hidden="true">
            <Check size={24} />
          </div>
          <h2>תודה, קיבלנו את הפנייה</h2>
          <p className={styles.cardIntro}>
            נחזור אליכם ביום עסקים, בשעה שביקשתם. אם תרצו להוסיף פרט, אפשר להשאיר הודעה בשיחה.
          </p>
        </div>
      </div>
    );
  }

  return (
    <form id="contact-form" onSubmit={submit} className={styles.card} noValidate>
      <h2>נשמח לחזור אליכם</h2>
      <p className={styles.cardIntro}>כמה פרטים קצרים, ונמשיך בשיחה בזמן שבחרתם.</p>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="insurance-full-name">
          שם מלא
        </label>
        <input
          id="insurance-full-name"
          required
          value={form.fullName}
          autoComplete="name"
          onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
          placeholder="השם המלא שלכם"
          maxLength={80}
          className={styles.input}
        />
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="insurance-phone">
          טלפון נייד
        </label>
        <input
          id="insurance-phone"
          required
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={form.phone}
          onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
          placeholder="050-1234567"
          maxLength={25}
          className={styles.input}
        />
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="insurance-email">
          אימייל, אם נוח לכם
        </label>
        <input
          id="insurance-email"
          type="email"
          autoComplete="email"
          value={form.email}
          onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
          placeholder="name@example.com"
          maxLength={120}
          className={styles.input}
        />
      </div>

      <div className={styles.field}>
        <span className={styles.label} id="insurance-time-label">
          מתי נוח שנחזור אליכם
        </span>
        <div className={styles.slots} role="group" aria-labelledby="insurance-time-label">
          {TIME_SLOTS.map((slot) => {
            const active = form.preferredTime === slot.key;
            return (
              <button
                key={slot.key}
                type="button"
                aria-pressed={active}
                onClick={() => setForm((f) => ({ ...f, preferredTime: slot.key }))}
                className={`${styles.slot} ${active ? styles.slotActive : ''}`}
              >
                <span className={styles.slotLabel}>{slot.label}</span>
                <span className={styles.slotHours} dir="ltr">
                  {slot.hours}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="insurance-notes">
          במה תרצו שנתמקד, אם יש משהו מסוים
        </label>
        <textarea
          id="insurance-notes"
          value={form.notes}
          onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
          rows={3}
          placeholder="למשל: ביטוח בריאות, חידוש רכב, או בדיקה של פוליסה קיימת"
          maxLength={800}
          className={styles.textarea}
        />
      </div>

      <label className={styles.consent}>
        <input
          type="checkbox"
          checked={form.consent}
          onChange={(e) => setForm((f) => ({ ...f, consent: e.target.checked }))}
        />
        <span>
          אני מאשר/ת שסוכן Assurance יחזור אליי בנושא הפנייה, ושהפרטים יישמרו במאגר המידע של החברה.
        </span>
      </label>

      {error && (
        <div className={styles.error} role="alert">
          {error}
        </div>
      )}

      <button type="submit" disabled={submitting} className={styles.submit}>
        {submitting ? 'שולחים...' : 'שלחו ואחזור אליכם'}
      </button>

      <p className={styles.privacy}>הפרטים נשמרים אצלנו בלבד, ואינם מועברים לצד שלישי.</p>
    </form>
  );
}
