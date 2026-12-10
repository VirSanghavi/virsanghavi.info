import type { ReactNode } from "react";
import { site } from "@/lib/site";
import {
  CalComIcon,
  GitHubIcon,
  InstagramIcon,
  LinkedInIcon,
  MailIcon,
  PhoneIcon,
  ResumeIcon,
  XIcon,
} from "./icons";

export type SocialLink = {
  href: string;
  title: string;
  external?: boolean;
  icon: ReactNode;
};

/**
 * The one canonical list of contact/social links, rendered identically in the
 * homepage hero and the site footer.
 */
export const socialLinks: SocialLink[] = [
  { href: `tel:${site.phone.replace(/-/g, "")}`, title: "Phone", icon: <PhoneIcon /> },
  { href: `mailto:${site.email}`, title: "Email", icon: <MailIcon /> },
  { href: site.calUrl, title: "Book a call", external: true, icon: <CalComIcon /> },
  {
    href: site.linkedinUrl,
    title: "LinkedIn",
    external: true,
    icon: <LinkedInIcon />,
  },
  {
    href: site.instagramUrl,
    title: "Instagram",
    external: true,
    icon: <InstagramIcon />,
  },
  { href: site.xUrl, title: "X", external: true, icon: <XIcon /> },
  {
    href: site.githubUrl,
    title: "GitHub",
    external: true,
    icon: <GitHubIcon />,
  },
  { href: site.resumePath, title: "Resume", external: true, icon: <ResumeIcon /> },
];

export function SocialRow({ className }: { className: string }) {
  return (
    <div className={className}>
      {socialLinks.map((link) => (
        <a
          key={link.title}
          href={link.href}
          title={link.title}
          aria-label={link.title}
          {...(link.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        >
          {link.icon}
        </a>
      ))}
    </div>
  );
}
