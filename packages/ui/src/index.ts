export type ClassValue = string | false | null | undefined;

export function cn(...inputs: ClassValue[]): string {
  return inputs.filter((value): value is string => Boolean(value)).join(" ");
}

export function getTextDirection(language: "ar" | "en"): "rtl" | "ltr" {
  return language === "ar" ? "rtl" : "ltr";
}
