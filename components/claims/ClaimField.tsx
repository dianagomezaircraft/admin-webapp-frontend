'use client';

import { useState } from 'react';
import { X } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { Label } from '@/components/ui/Label';
import { Textarea } from '@/components/ui/Textarea';
import { ATTACHMENT_LIMITS, type FieldDef } from '@/lib/claims.config';
import { validateFile } from '@/lib/claims.logic';
import type { Airline } from '@/lib/airlines';

interface Props {
  field: FieldDef;
  value: string;
  error?: string;
  airlines: Airline[];
  files: File[];
  onChange: (key: string, value: string) => void;
  onTouch: (key: string) => void;
  onFiles: (key: 'photos' | 'other_files', files: File[]) => void;
}

const selectClass =
  'w-full px-3 py-2 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent';

export function ClaimField({ field, value, error, airlines, files, onChange, onTouch, onFiles }: Props) {
  const [fileErrors, setFileErrors] = useState<string[]>([]);
  const id = `claim-${field.key}`;

  const label = (
    <Label htmlFor={id}>
      {field.label} {field.required && <span className="text-red-500">*</span>}
    </Label>
  );
  const hint = field.hint && !error && <p className="mt-1 text-xs text-gray-500">{field.hint}</p>;
  const errorMsg = error && <p className="mt-1 text-sm text-red-600">{error}</p>;

  if (field.type === 'file') {
    const key = field.key as 'photos' | 'other_files';
    const lim = ATTACHMENT_LIMITS[key];
    const addFiles = (list: FileList | null) => {
      if (!list) return;
      const accepted: File[] = [];
      const errs: string[] = [];
      for (const file of Array.from(list)) {
        const e = validateFile(file, key, files.length + accepted.length);
        if (e) errs.push(e);
        else accepted.push(file);
      }
      setFileErrors(errs);
      if (accepted.length) onFiles(key, [...files, ...accepted]);
    };
    return (
      <div>
        {label}
        <input
          id={id}
          type="file"
          multiple
          // No `capture`: on mobile the OS offers both camera and gallery.
          accept={lim.accept ? lim.accept.join(',') : undefined}
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = '';
          }}
          className="block w-full text-sm text-gray-700 file:mr-3 file:rounded file:border-0 file:bg-gray-200 file:px-3 file:py-2 file:text-sm file:font-medium hover:file:bg-gray-300"
        />
        <p className="mt-1 text-xs text-gray-500">
          {lim.accept ? 'JPG or PNG' : 'Any file type'} · up to {lim.maxCount} files · {Math.round(lim.maxBytes / 1024 / 1024)} MB each
        </p>
        {fileErrors.map((e) => (
          <p key={e} className="mt-1 text-sm text-red-600">{e}</p>
        ))}
        {files.length > 0 && (
          <ul className="mt-2 space-y-1">
            {files.map((file, i) => (
              <li key={`${file.name}-${i}`} className="flex items-center justify-between rounded bg-gray-50 px-3 py-1.5 text-sm">
                <span className="truncate">{file.name} <span className="text-gray-500">({(file.size / 1024 / 1024).toFixed(1)} MB)</span></span>
                <button type="button" aria-label={`Remove ${file.name}`} onClick={() => onFiles(key, files.filter((_, j) => j !== i))}>
                  <X className="h-4 w-4 text-gray-500 hover:text-red-600" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  if (field.type === 'select' || field.type === 'airline') {
    const options =
      field.type === 'airline'
        ? airlines.map((a) => ({ value: a.id, text: `${a.name} (${a.code})` }))
        : (field.options ?? []).map((o) => ({ value: o, text: o }));
    return (
      <div>
        {label}
        <select
          id={id}
          className={`${selectClass} ${error ? 'border-red-500' : ''}`}
          value={value}
          onChange={(e) => {
            onChange(field.key, e.target.value);
            onTouch(field.key);
          }}
        >
          <option value="">Select...</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>{o.text}</option>
          ))}
        </select>
        {field.notice && value === field.notice.whenEquals && (
          <p className="mt-1 text-sm text-amber-700">{field.notice.text}</p>
        )}
        {hint}
        {errorMsg}
      </div>
    );
  }

  if (field.type === 'textarea') {
    return (
      <div>
        {label}
        <Textarea
          id={id}
          value={value}
          className={error ? 'border-red-500' : ''}
          onChange={(e) => onChange(field.key, e.target.value)}
          onBlur={() => onTouch(field.key)}
        />
        {field.maxLength && (
          <p className="mt-1 text-right text-xs text-gray-500">
            {value.trim().length}/{field.maxLength}
          </p>
        )}
        {hint}
        {errorMsg}
      </div>
    );
  }

  return (
    <div>
      {label}
      <Input
        id={id}
        type={field.type === 'datetime' ? 'datetime-local' : field.type === 'number' ? 'number' : field.format === 'email' ? 'email' : 'text'}
        step={field.type === 'number' ? (field.integer ? 1 : 0.01) : undefined}
        value={value}
        error={error}
        onChange={(e) => onChange(field.key, e.target.value)}
        onBlur={() => onTouch(field.key)}
      />
      {hint}
    </div>
  );
}
