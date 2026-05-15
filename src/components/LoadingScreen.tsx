import { KomusicLogo } from './KomusicLogo';

export default function LoadingScreen({ done }: { done: boolean }) {
  return (
    <div className={`loading-screen ${done ? 'loading-screen--done' : ''}`}>
      <div className="loading-orb" />
      <KomusicLogo />
      <p>Menyiapkan studio musik kamu...</p>
      <div className="loading-line"><span /></div>
    </div>
  );
}
