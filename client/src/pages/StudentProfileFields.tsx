import { Input, SelectInput } from '@/components/ui/input';
import { doctoralLabel } from '@/lib/utils';
import type { Department, Programme } from '@/types/lms';

export const registrationModes = ['FULL_TIME_HTRA', 'FULL_TIME_EXTERNAL', 'PART_TIME', 'DIRECT', 'LATERAL', 'INTEGRATED'];

export function blankStudent(year: string) {
  return {
    rollNumber: '', departmentId: '', programmeId: '', admissionYear: year,
    currentSemester: '1', section: 'A', provisionalRegDate: '', phdMode: '',
  };
}
type Details = ReturnType<typeof blankStudent>;

export function studentPayload(s: Details, programmes: Programme[] = []) {
  const phd = programmes.find(p => p.id === s.programmeId)?.level === 'PHD';
  return {
    rollNumber: s.rollNumber.trim(), departmentId: s.departmentId, programmeId: s.programmeId,
    admissionYear: Number(s.admissionYear),
    ...(phd ? { provisionalRegDate: s.provisionalRegDate, phdMode: s.phdMode }
      : { currentSemester: Number(s.currentSemester), section: s.section.trim() }),
  };
}

export function StudentProfileFields({ value, onChange, departments = [], programmes = [], fixedDepartment, doctoral }: {
  value: Details; onChange: (value: Details) => void; departments?: Department[]; programmes?: Programme[];
  fixedDepartment?: boolean; doctoral?: boolean;
}) {
  const options = programmes.filter(p => p.departmentId === value.departmentId && p.isActive &&
    (doctoral === undefined || (p.level === 'PHD') === doctoral));
  const phd = options.find(p => p.id === value.programmeId)?.level === 'PHD';
  function field(name: keyof Details) {
    return { required: true, value: value[name], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      onChange({ ...value, [name]: e.target.value }) };
  }
  return (
    <fieldset className="min-w-0 space-y-3 border-t border-border pt-4">
      <legend className="float-left mb-3 w-full text-sm font-semibold">Academic details</legend>
      <div className="clear-both grid gap-3 text-xs font-semibold sm:grid-cols-2 [&_label]:grid [&_label]:min-w-0 [&_label]:gap-1 [&_input]:font-normal [&_select]:font-normal">
        <label>Department
          <SelectInput required disabled={fixedDepartment} value={value.departmentId} onChange={e =>
            onChange({ ...value, departmentId: e.target.value, programmeId: '', provisionalRegDate: '', phdMode: '' })}>
            <option value="" disabled>Select department</option>
            {departments.filter(d => d.isActive).map(d => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
          </SelectInput>
        </label>
        <label>Programme
          <SelectInput required value={value.programmeId} onChange={e =>
            onChange({ ...value, programmeId: e.target.value, provisionalRegDate: '', phdMode: '' })}>
            <option value="" disabled>{!value.departmentId ? 'Select department first' : options.length ? 'Select programme' : 'No active programmes'}</option>
            {options.map(p => <option key={p.id} value={p.id}>{p.code}</option>)}
          </SelectInput>
        </label>
        <label>Roll number<Input {...field('rollNumber')} minLength={2} maxLength={32} pattern=".*\S.*" /></label>
        <label>Admission year<Input {...field('admissionYear')} type="number" min={2000} max={2100} /></label>
        {phd ? <>
          <label>Provisional registration date<Input {...field('provisionalRegDate')} type="date" /></label>
          <label>Registration mode
            <SelectInput {...field('phdMode')}>
              <option value="" disabled>Select mode</option>
              {registrationModes.map(m => <option key={m} value={m}>{doctoralLabel(m)}</option>)}
            </SelectInput>
          </label>
        </> : value.programmeId && <>
          <label>Current semester<Input {...field('currentSemester')} type="number" min={1} max={16} /></label>
          <label>Section<Input {...field('section')} maxLength={8} pattern=".*\S.*" /></label>
        </>}
      </div>
    </fieldset>
  );
}
