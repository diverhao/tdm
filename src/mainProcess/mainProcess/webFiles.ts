import express, { NextFunction, Request, RequestHandler, Response } from "express";
import * as fs from "fs";
import path from "path";
import { promisify } from "util";
import { gzip } from "zlib";

const compress = promisify(gzip);

// one day, the names of these files do not change with their contents
const imageAndFontMaxAge = 24 * 3600;
const imageOrFontFile = /\.(ttf|otf|woff2?|png|jpe?g|gif|svg)$/i;

/**
 * The profiles that are shipped with TDM are not for web pages, they contain the settings of a site's database.
 * The script of the main window also has them, and there is no main window in web mode.
 */
const hiddenFiles = ["resources/profiles", "mainwindow"];

const isHiddenFile = (rootFolder: string, filePath: string): boolean => {
    const name = path.relative(rootFolder, filePath).replaceAll("\\", "/").toLowerCase();
    return hiddenFiles.some((hiddenFile) => name.startsWith(hiddenFile));
};

const createHiddenFilesHandler = (rootFolder: string): RequestHandler => {
    const getRealPath = (fileName: string) => fs.promises.realpath(fileName).catch(() => fileName);

    return async (request, response, next) => {
        try {
            const filePath = path.join(rootFolder, decodeURIComponent(request.path));
            // The disk finds a file also under names that are written in another way, on macOS for example with "ſ"
            // for "s". The real path has the name as it is on the disk.
            if (isHiddenFile(rootFolder, filePath) || isHiddenFile(await getRealPath(rootFolder), await getRealPath(filePath))) {
                response.sendStatus(404);
                return;
            }
        } catch (e) {
            // not a valid address, let express.static answer
        }
        next();
    };
};

/**
 * Serve the scripts and style sheets compressed, that is about 1/4 of the size.
 *
 * Each file is compressed once, upon the first request, and kept in memory until the file changes.
 */
const createCompressedFilesHandler = (rootFolder: string): RequestHandler => {
    const compressedFiles = new Map<string, { etag: string, contents: Promise<Buffer> }>();

    return async (request: Request, response: Response, next: NextFunction) => {
        const isGet = request.method === "GET" || request.method === "HEAD";
        if (!isGet || !/\.(js|css)$/.test(request.path)) {
            return next();
        }
        try {
            const filePath = path.join(rootFolder, decodeURIComponent(request.path));
            if (!filePath.startsWith(rootFolder + path.sep)) {
                return next();
            }
            response.vary("Accept-Encoding");
            if (request.acceptsEncodings("gzip") !== "gzip") {
                return next();
            }

            const { size, mtimeMs } = await fs.promises.stat(filePath);
            const etag = `W/"${size.toString(16)}-${Math.round(mtimeMs).toString(16)}-gzip"`;
            let file = compressedFiles.get(filePath);
            if (file?.etag !== etag) {
                file = { etag: etag, contents: fs.promises.readFile(filePath).then((contents) => compress(contents)) };
                compressedFiles.set(filePath, file);
                // try again upon the next request
                file.contents.catch(() => compressedFiles.delete(filePath));
            }
            const contents = await file.contents;

            // the name of a script stays the same after an update, so the browser must ask each time if it has changed
            response.set({ "Content-Encoding": "gzip", "Cache-Control": "public, max-age=0", "ETag": etag });
            response.type(path.extname(filePath)).send(contents);
        } catch (e) {
            // let express.static answer, e.g. when the file does not exist
            next();
        }
    };
};

/**
 * Handlers that serve the files in the webpack folder to the web pages.
 */
export const createWebFilesHandlers = (rootFolder: string): RequestHandler[] => {
    return [
        createHiddenFilesHandler(rootFolder),
        createCompressedFilesHandler(rootFolder),
        express.static(rootFolder, {
            setHeaders: (response, filePath) => {
                if (imageOrFontFile.test(filePath)) {
                    response.set("Cache-Control", `public, max-age=${imageAndFontMaxAge}`);
                }
            },
        }),
    ];
};
