/**
 * The program in the thread of the File Converter, see EdlFileConverterThread in the "file" folder. It converts one file or
 * the files in a folder, and it tells the main process about each file and about the end.
 */
import * as fs from "fs";
import path from "path";
import { FileReader, type_conversionReport } from '../file/FileReader';
import { parentPort, workerData } from 'worker_threads';

const start = async (options: { src: string, dest: string, depth: number }) => {
    const report = (message: type_conversionReport) => parentPort?.postMessage(message);
    // the user may type a name that is relative to the working directory of TDM
    const src = path.resolve(options["src"]);
    const dest = path.resolve(options["dest"]);
    if (fs.statSync(src).isDirectory()) {
        await FileReader.convertFolder(src, dest, options["depth"], report);
    } else {
        await FileReader.convertFile(src, dest, report);
    }
}

start(workerData).then(() => {
    parentPort?.postMessage({ type: "all-files-conversion-finished" });
})
