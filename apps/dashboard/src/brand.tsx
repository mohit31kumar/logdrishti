type BrandLogoProps = {
  dark?: boolean;
  compactOnMobile?: boolean;
};

/** Theme variants generated from the official Shaitanishakti Icons artwork. */
export function BrandLogo({
  dark = false,
  compactOnMobile = false,
}: BrandLogoProps) {
  const base = `${import.meta.env.BASE_URL}brand/log-drishti`;
  const suffix = dark ? "-dark" : "";
  return (
    <picture className={compactOnMobile ? "brand brand--compact" : "brand"}>
      {compactOnMobile && (
        <source
          media="(max-width: 700px)"
          srcSet={`${base}-mark${suffix}.svg`}
        />
      )}
      <img
        src={`${base}${suffix}.svg`}
        alt="LogDrishti"
        width={412}
        height={88}
      />
    </picture>
  );
}
