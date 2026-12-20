"use client";

import { cn } from "@/lib/utils/cn";
import { HEARD_SOURCES, JOB_SITES, REFERRAL_RELATIONS, SOCIAL_PLATFORMS, type HeardFrom, type HeardSource } from "@/lib/utils/talent-heard";

// The application form's last question: how they heard about BuildableLabs. They can pick several;
// each one opens the specifics it needs (which platform, which site, who referred them and why…).
export function HeardStep({ value, onChange, label, input }: { value: HeardFrom; onChange: (next: HeardFrom) => void; label: string; input: string }) {
  const has = (key: HeardSource) => value.sources.includes(key);
  const toggleSource = (key: HeardSource) => onChange({ ...value, sources: has(key) ? value.sources.filter((item) => item !== key) : [...value.sources, key] });
  const toggleIn = (field: "social" | "jobSites", item: string) =>
    onChange({ ...value, [field]: value[field].includes(item) ? value[field].filter((entry) => entry !== item) : [...value[field], item] });
  const chip = (on: boolean) =>
    cn(
      "border px-3.5 py-2 text-sm transition-all",
      on ? "border-[#275bff] bg-[#0b3fde]/30 text-white shadow-[0_0_20px_-6px_#275bff]" : "border-white/15 text-[#9aa1b2] hover:border-white/40 hover:text-white",
    );
  const detail = "mt-6 border-l border-[#275bff]/40 pl-5";

  return (
    <>
      <div className="mt-8">
        <span className={label}>Pick all that apply</span>
        <div className="mt-3 flex flex-wrap gap-2">
          {HEARD_SOURCES.map((source) => (
            <button key={source.key} type="button" aria-pressed={has(source.key)} onClick={() => toggleSource(source.key)} className={chip(has(source.key))}>
              {source.label}
            </button>
          ))}
        </div>
      </div>

      {has("social") ? (
        <div className={detail}>
          <span className={label}>Which platform?</span>
          <div className="mt-3 flex flex-wrap gap-2">
            {SOCIAL_PLATFORMS.map((platform) => (
              <button key={platform} type="button" aria-pressed={value.social.includes(platform)} onClick={() => toggleIn("social", platform)} className={chip(value.social.includes(platform))}>
                {platform}
              </button>
            ))}
          </div>
          {value.social.includes("Another platform") ? (
            <input value={value.socialOther} onChange={(event) => onChange({ ...value, socialOther: event.target.value })} maxLength={80} placeholder="Name the platform" className={input} />
          ) : null}
        </div>
      ) : null}

      {has("referral") ? (
        <div className={cn(detail, "grid gap-6 sm:grid-cols-2")}>
          <label className="block">
            <span className={label}>Who referred you?</span>
            <input value={value.referral.name} onChange={(event) => onChange({ ...value, referral: { ...value.referral, name: event.target.value } })} maxLength={120} placeholder="Their full name" className={input} />
          </label>
          <label className="block">
            <span className={label}>How do you know them?</span>
            <select
              value={value.referral.relation}
              onChange={(event) => onChange({ ...value, referral: { ...value.referral, relation: event.target.value } })}
              className={cn(input, "bg-transparent [&>option]:bg-[#0b0d12]")}
            >
              <option value="">Choose one</option>
              {REFERRAL_RELATIONS.map((relation) => (
                <option key={relation} value={relation}>
                  {relation}
                </option>
              ))}
            </select>
          </label>
          {value.referral.relation === "Someone else" ? (
            <label className="block sm:col-span-2">
              <span className={label}>How are you connected?</span>
              <input value={value.referral.relationOther} onChange={(event) => onChange({ ...value, referral: { ...value.referral, relationOther: event.target.value } })} maxLength={80} placeholder="e.g. My cousin's manager" className={input} />
            </label>
          ) : null}
          <label className="block sm:col-span-2">
            <span className={label}>Why did they recommend BuildableLabs?</span>
            <textarea
              value={value.referral.why}
              onChange={(event) => onChange({ ...value, referral: { ...value.referral, why: event.target.value } })}
              rows={2}
              maxLength={600}
              placeholder="What they told you about us, or why they thought you'd fit."
              className={cn(input, "resize-none text-base sm:text-lg")}
            />
          </label>
        </div>
      ) : null}

      {has("job_site") ? (
        <div className={detail}>
          <span className={label}>Which job site or search?</span>
          <div className="mt-3 flex flex-wrap gap-2">
            {JOB_SITES.map((site) => (
              <button key={site} type="button" aria-pressed={value.jobSites.includes(site)} onClick={() => toggleIn("jobSites", site)} className={chip(value.jobSites.includes(site))}>
                {site}
              </button>
            ))}
          </div>
          {value.jobSites.includes("Another site") ? (
            <input value={value.jobSiteOther} onChange={(event) => onChange({ ...value, jobSiteOther: event.target.value })} maxLength={80} placeholder="Name the site" className={input} />
          ) : null}
        </div>
      ) : null}

      {has("college") ? (
        <label className={cn(detail, "block")}>
          <span className={label}>Which college?</span>
          <input value={value.college} onChange={(event) => onChange({ ...value, college: event.target.value })} maxLength={160} placeholder="College name and city" className={input} />
        </label>
      ) : null}

      {has("event") ? (
        <label className={cn(detail, "block")}>
          <span className={label}>Which event?</span>
          <input value={value.event} onChange={(event) => onChange({ ...value, event: event.target.value })} maxLength={160} placeholder="Event name, and where or when" className={input} />
        </label>
      ) : null}

      {has("other") ? (
        <label className={cn(detail, "block")}>
          <span className={label}>Where exactly?</span>
          <input value={value.other} onChange={(event) => onChange({ ...value, other: event.target.value })} maxLength={300} placeholder="Tell us specifically" className={input} />
        </label>
      ) : null}
    </>
  );
}
