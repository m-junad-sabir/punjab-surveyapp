import { Link } from 'react-router-dom';

export default function HelpPage() {
  return (
    <div>
      <h1>Help</h1>
      <p className="text-muted" style={{ margin: '6px 0 16px' }}>
        Quick guidance for using the survey app in the field.
      </p>

      <section className="card" style={{ marginBottom: 12 }}>
        <h2>Save and submit surveys</h2>
        <p>Draft surveys are saved on this device and appear under My Surveys. Submit a completed survey to add it to the sync queue.</p>
        <Link to="/surveys" className="btn btn-outline btn-sm" style={{ marginTop: 10 }}>Open My Surveys</Link>
      </section>

      <section className="card" style={{ marginBottom: 12 }}>
        <h2>Sync data</h2>
        <p>Connect to the internet and open Sync to upload pending surveys and photos. Keep the app open until the upload finishes.</p>
        <Link to="/sync" className="btn btn-outline btn-sm" style={{ marginTop: 10 }}>Open Sync</Link>
      </section>

      <section className="card" style={{ marginBottom: 12 }}>
        <h2>Working offline</h2>
        <p>Download the questionnaire before going offline. Saved surveys and photos stay on this device until they are synced or deleted.</p>
        <p className="form-hint">Clearing cached data preserves saved surveys, photos, and sync history, but removes the cached questionnaire and app files.</p>
      </section>

      <section className="card">
        <h2>Need assistance?</h2>
        <p>Contact your supervisor or your survey administrator if a survey cannot be submitted or reviewed.</p>
      </section>
    </div>
  );
}
