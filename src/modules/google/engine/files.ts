import { tryService } from '@/kernel/services';
import { basename, vfs } from '@/kernel/vfs';
import { bytes } from '@/ui/format';
import { parseVfsUrl, vfsUrl } from '@/ui/media-url';
import { mimeOf } from '@/ui/mime';
import { inWords, look, shown } from '@/world/pictures';
import type { Email, EmailAttachment } from '@/contracts/comms';
import type { MediaItem } from '@/contracts/common';

type File = Omit<EmailAttachment, 'id'>;

const READABLE = /^text\/|json|csv|xml|javascript|markdown|yaml|x-python|x-sh/;
const visible = ({ mime, url }: File): Pick<MediaItem, 'kind' | 'url'> | null =>
  /^(image|video)\//.test(mime)
    ? { kind: mime.startsWith('video') ? 'video' : mime === 'image/gif' ? 'gif' : 'image', url }
    : null;

/** What somebody sees who opens a file: the beginning of a text, what a picture shows. */
async function describe(file: File): Promise<string> {
  const { name, mime, sizeBytes, url } = file;
  const head = `${name}, ${mime}, ${bytes(sizeBytes)}`;
  const picture = visible(file);
  if (picture) {
    await look([picture]);
    const shows = shown(picture);
    return shows ? `${head}. It shows: ${shows}` : head;
  }
  const place = parseVfsUrl(url);
  if (!place || sizeBytes > 400_000 || !READABLE.test(mime))
    return `${head}. It could not be opened, only its name is known.`;
  const text = await vfs.readText(place.volume, place.path).catch(() => '');
  return text
    ? `${head}\n<file name="${name}">\n${text.slice(0, 1800)}${text.length > 1800 ? '\n[...]' : ''}\n</file>`
    : head;
}

/** A mail for the player's assistant: what its pictures say belongs to its words. The latest are looked at first. */
export async function readAlong(mails: Email[]): Promise<Map<string, { said: string; files: string[] }>> {
  const picturesOf = ({ attachments = [] }: Email): ReturnType<typeof visible>[] => attachments.map(visible);
  const latest = mails.slice(-4).flatMap((one) => picturesOf(one).flatMap((picture) => picture ?? []));
  if (latest.length) await look(latest.slice(-3));
  return new Map(
    mails.map((one) => [
      one.id,
      {
        said: inWords(
          '',
          picturesOf(one).flatMap((picture) => picture ?? [])
        ),
        files: (one.attachments ?? []).filter((file) => !visible(file)).map(({ name }) => name)
      }
    ])
  );
}

export async function describeAttachments(item: Email): Promise<string> {
  const files = await Promise.all((item.attachments ?? []).slice(0, 5).map(describe));
  return files.map((text) => `[Attachment] ${text}`).join('\n');
}

/** What a Drive link shows to somebody else. Undefined for any other address. */
export async function describeDriveLink(url: string): Promise<string | undefined> {
  if (!/^https:\/\/(drive\.google\.com\/file|colab\.research\.google\.com\/drive)\//.test(url))
    return undefined;
  const file = tryService('googleDrive')?.fileAt(url);
  const stat = file && (await vfs.stat(file.volume, file.path));
  if (!file || !stat) return 'a Google Drive page that says the file does not exist';
  if (!file.open) return 'a Google Drive page that says "You need access"; the file stays closed to them';
  return `a file in Google Drive: ${await describe({
    name: basename(file.path),
    mime: mimeOf(file.path),
    sizeBytes: stat.size,
    url: vfsUrl(file.volume, file.path)
  })}`;
}
