import type { RendererChannel } from "../../channel/ChannelsManager";
import type { SeqProgram } from "./SeqProgram";

export class SeqChannel {
    _program: SeqProgram;
    _channel: RendererChannel | undefined = undefined;
    constructor(program: SeqProgram) {
        this._program = program;
    }

    getProgram = () => {
        return this._program;
    }

    setChannel = (channel: RendererChannel) => {
        this._channel = channel;
    }

    getChannel = () => {
        return this._channel;
    }
}
