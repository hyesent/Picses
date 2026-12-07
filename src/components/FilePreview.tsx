import { useEffect, useState } from 'react';

/** Creates and revokes preview URLs with the component lifecycle. */
export default function FilePreview({ file, alt, className }: { file: Blob; alt: string; className?: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url ? <img className={className} src={url} alt={alt} /> : null;
}
