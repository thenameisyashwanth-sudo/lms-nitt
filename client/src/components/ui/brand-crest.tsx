import { useState } from 'react';
import { GraduationCap } from 'lucide-react';
import { cn } from '@/lib/utils';

interface BrandCrestProps {
  className?: string;
  imgClassName?: string;
  iconClassName?: string;
}

export function BrandCrest({ className, imgClassName, iconClassName }: BrandCrestProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-white p-0.5',
        imgFailed && 'bg-[#0B1F3A] text-amber-400 border border-white/15',
        className
      )}
    >
      {!imgFailed ? (
        <img
          src="/nitt-logo.jpg"
          alt="NIT Tiruchirappalli"
          onError={() => setImgFailed(true)}
          className={cn('h-full w-full rounded-full object-contain', imgClassName)}
        />
      ) : (
        <GraduationCap className={cn('h-5 w-5 text-amber-400', iconClassName)} />
      )}
    </div>
  );
}
