import Image from "next/image";

export interface LogoProps {
  size?: number;
  className?: string;
}

export function Logo({ size = 40, className = "" }: LogoProps) {
  return (
    <Image
      src="/logo.png"
      alt="GallaFlow"
      width={size}
      height={size}
      className={className}
      priority
    />
  );
}
