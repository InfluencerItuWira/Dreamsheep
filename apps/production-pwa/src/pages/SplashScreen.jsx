import { useEffect } from "react";

export default function SplashScreen({ onFinish }) {
  useEffect(() => {
    const timer = setTimeout(() => {
      onFinish?.();
    }, 1800);
    return () => clearTimeout(timer);
  }, [onFinish]);

  return (
    <main
      onClick={onFinish}
      className="flex-1 min-h-screen flex flex-col items-center justify-center px-8 cursor-pointer select-none"
      style={{
        background:
          "linear-gradient(180deg, #E7F0FA 0%, #FFFFFF 48%, #DCE9F8 100%)",
      }}
    >
      <div className="flex flex-col items-center animate-fade-in">
        <img
          src="/assets/dreamsheep-logo.png"
          alt="Logo DREAMSHEEP"
          className="w-60 max-w-[78%] h-auto object-contain drop-shadow-xs"
        />
      </div>
    </main>
  );
}
