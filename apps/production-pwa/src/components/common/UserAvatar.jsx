import { useEffect, useState } from "react";

/** Renders a circular user photo avatar with automatic fallback to gradient initials. */
export default function UserAvatar({ user, className = "h-10 w-10 text-sm" }) {
  const [imgFailed, setImgFailed] = useState(false);
  const avatarUrl = user?.avatarUrl || "";
  const initial = (user?.fullName || user?.username || "D").trim().charAt(0).toUpperCase() || "D";

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  if (avatarUrl && !imgFailed) {
    return (
      <img
        src={avatarUrl}
        alt={`Foto profil ${user?.fullName || user?.username || "pengguna"}`}
        onError={() => setImgFailed(true)}
        className={`rounded-full object-cover bg-[#EEF4FC] ${className}`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`rounded-full bg-gradient-to-br from-[#23436B] to-[#8B5E3A] font-bold text-white flex items-center justify-center select-none ${className}`}
    >
      {initial}
    </div>
  );
}
