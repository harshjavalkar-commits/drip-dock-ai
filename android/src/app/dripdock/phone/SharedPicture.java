package app.dripdock.phone;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;

/** Keeps the last shared picture in the app's cache, and lets the chosen app read that one file. */
public final class SharedPicture extends ContentProvider {
    private static final String AT = "content://app.dripdock.phone.shared/";

    static Uri put(Context context, String name, byte[] picture) throws IOException {
        File folder = new File(context.getCacheDir(), "shared");
        folder.mkdirs();
        File[] old = folder.listFiles();
        if (old != null) for (File file : old) file.delete();
        String safe = name.replaceAll("[^A-Za-z0-9._-]", "-");
        try (FileOutputStream out = new FileOutputStream(new File(folder, safe))) {
            out.write(picture);
        }
        return Uri.parse(AT + safe);
    }

    private File file(Uri uri) {
        // Only the last part of the address counts, so nothing outside the folder can be named.
        return new File(new File(getContext().getCacheDir(), "shared"), new File("/" + uri.getLastPathSegment()).getName());
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        return ParcelFileDescriptor.open(file(uri), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public Cursor query(Uri uri, String[] columns, String where, String[] values, String order) {
        MatrixCursor row = new MatrixCursor(
                new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE});
        row.addRow(new Object[] {file(uri).getName(), file(uri).length()});
        return row;
    }

    @Override
    public String getType(Uri uri) {
        return "image/png";
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String where, String[] values) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String where, String[] args) {
        return 0;
    }
}
