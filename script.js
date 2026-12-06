/**
 * @type {AudioContext}
 */
var audioCtx = null;
/**
 * @type {{string: VisibleNode}}
 */
var activeNodes = {};

var kCodedAttributes = new Set();

function updateKCodes() {
    kCodedAttributes.forEach((attr) => {
        attr.tick()
    });
    requestAnimationFrame(updateKCodes);
}

requestAnimationFrame(updateKCodes);

class VisibleNodeAttribute {
    constructor(title, defaultValue, audioParam, ctx, changecb = (v) => { }) {
        this.cachedPortaTime = 0.001;
        this.title = title;
        this.defaultValue = defaultValue;
        this.audioParam = audioParam;
        this.ctx = ctx;
        this.isKCoded = false;
        this.kCodeConfig = null;
        this.modGain = null;
        this.offsetNode = null;
        this.id = Math.random().toString(36).substring(2);
        this.changecb = changecb;
    }

    make(currentAttributeHtml, v = Infinity) {
        currentAttributeHtml.querySelector(".node-attr-title").textContent = this.title;
        if (v == Infinity) currentAttributeHtml.querySelector(".node-attr-input").value = this.defaultValue;
        else currentAttributeHtml.querySelector(".node-attr-input").value = v.toString();

        currentAttributeHtml.querySelector("input").addEventListener("change", (ev) => this.handleChange(ev.target.value))

        return currentAttributeHtml;
    }

    serialze(idMap) {
        if (this.isKCoded)
            return this.value.replace(this.kCodeConfig.nodeId, idMap[this.kCodeConfig.nodeId])
        return this.value || this.defaultValue.toString();
    }

    handleChange(value, t = 0.001) {
        this.value = value;
        var kCodes = ")!\"£$%^&*(";
        if (!value) {
            this.disableKCode();
            return;
        }
        this.cachedPortaTime = t;

        const strVal = String(value);
        if (kCodes.indexOf(strVal.substring(0, 1)) !== -1) {
            var channel = kCodes.indexOf(strVal.substring(0, 1));
            var ab = strVal.substring(1).split("/");
            var nodeId = ab[0];
            var exDat = ab.length > 1 && ab[1] !== "" ? parseFloat(ab[1]) : 1;
            var plsDat = ab.length > 2 && ab[2] !== "" ? parseFloat(ab[2]) : 0;
            this.disableKCode();
            this.isKCoded = true;
            this.kCodeConfig = { channel, nodeId, multiplier: exDat, add: plsDat };

            const node = activeNodes[nodeId];
            const modNode = node && typeof node.getModulationNode === "function"
                ? node.getModulationNode(channel)
                : null;

            if (modNode && this.audioParam instanceof AudioParam) {
                this.audioParam.setValueAtTime(0, this.ctx.currentTime);
                this.modGain = this.ctx.createGain();
                this.modGain.gain.value = exDat;
                this.offsetNode = this.ctx.createConstantSource();
                this.offsetNode.offset.value = plsDat;
                this.offsetNode.connect(this.audioParam);
                this.offsetNode.start();
                this.modGain.connect(this.audioParam);
            } else {
                kCodedAttributes.add(this);
                this.tick();
            }
        } else {
            this.disableKCode();
            if (!isNaN(parseFloat(value))) {
                this.audioParam.setTargetAtTime(parseFloat(value), this.ctx.currentTime, t);
                if (this.changecb) this.changecb(parseFloat(value))
            }
        }

    }

    disableKCode() {
        this.isKCoded = false;
        this.kCodeConfig = null;
        kCodedAttributes.delete(this);
        if (this.modGain) {
            try {
                this.modGain.disconnect();
            } catch (e) { }
            this.modGain = null;
        }
        if (this.offsetNode) {
            try {
                this.offsetNode.stop();
                this.offsetNode.disconnect();
            } catch (e) {
                this.offsetNode = null
            }
        }
    }

    tick() {
        if (!this.isKCoded || !this.kCodeConfig) return;
        const { channel, nodeId, multiplier, add } = this.kCodeConfig;
        const node = activeNodes[nodeId];

        if (node && typeof node.getDataChannel === "function") {
            const rawVal = node.getDataChannel(channel, this.audioParam, multiplier);
            if (rawVal !== null && !isNaN(rawVal)) {
                this.audioParam.setTargetAtTime(rawVal * multiplier + add, this.ctx.currentTime, this.cachedPortaTime);
            }
        }
    }
}

class AudioFileNodeAttribute extends VisibleNodeAttribute {
    /**
     * 
     * @param {*} title 
     * @param {*} defaultValue 
     * @param {*} audioParam 
     * @param {AudioContext} ctx 
     */
    constructor(title, audioParam, ctx, createFunc = null) {
        super(title, 0, audioParam, ctx)
        this.title = title;
        this.defaultValue = 0;
        this.audioParam = audioParam;
        this.ctx = ctx;
        this.createFunc = createFunc;
        this.id = Math.random().toString(36).substring(2);
    }

    async handleChange(inputFile) {
        const soundBuffer = await inputFile.arrayBuffer()
        const sampleBuffer = await this.ctx.decodeAudioData(soundBuffer)
        if (this.createFunc) this.createFunc(sampleBuffer);
        else this.audioParam.buffer = sampleBuffer;
    }

    make(currentAttributeHtml) {
        currentAttributeHtml.querySelector(".node-attr-title").textContent = this.title;
        var inputEl = currentAttributeHtml.querySelector(".node-attr-input")
        inputEl.type = "file";
        inputEl.addEventListener("change", async (ev) => {
            if (inputEl.files.length > 0)
                this.handleChange(inputEl.files[0])
        })
        return currentAttributeHtml;

    }

    tick() { }
    disableKCode() { }

}

class PlayerNodeAttribute extends VisibleNodeAttribute {
    constructor(title, defaultValue, cb) {
        super(title, defaultValue, null, null)
        this.value = defaultValue;
        this.cb = cb;
    }

    handleChange(value) {
        this.value = value;
        this.cb(value)
    }
}

document.addEventListener("dblclick", (ev) => {
    var node = ev.target.closest(".node")
    if (node) {
        navigator.clipboard.writeText(node.getAttribute("data-id"));
    }
})

class VisibleNode {
    /**
     * 
     * @param {string} title 
     * @param {...VisibleNodeAttribute} attributes 
     * @param {boolean} hasIn 
     * @param {boolean} hasOut 
     * @param {Node} template 
     */
    constructor(id, title, hasIn, hasOut, template, ...attributes) {
        this.id = id;
        this.title = title;
        this.attributes = attributes;
        this.hasIn = hasIn;
        this.hasOut = hasOut
        this.template = template;
        this.pickedUp = false;
        this.connectSvg = {};
        this.cNodeType = "effect"
    }

    disconnect(other) { }


    cleanup() {
    }

    make(...attr) {
        this.templateInstance = this.template.cloneNode(true);
        switch (this.cNodeType) {
            case "time":
                this.templateInstance.style.setProperty("--node-header", "#c40000d6")
                this.templateInstance.style.setProperty("--node-btn", "#ff0000")
                this.templateInstance.style.setProperty("--node-btn-text", "white")
                this.templateInstance.style.setProperty("--node-main", "#ff0000d6")
                this.templateInstance.style.setProperty("--node-text", "#4a0000")
                break;
            case "source":
                this.templateInstance.style.setProperty("--node-header", "#00c421d6")
                this.templateInstance.style.setProperty("--node-btn", "#00ff2b")
                this.templateInstance.style.setProperty("--node-btn-text", "white")
                this.templateInstance.style.setProperty("--node-main", "#00ff2bd6")
                this.templateInstance.style.setProperty("--node-text", "#004a0c")
                break;
            case "effect":
            default:
                break;
        }
        this.templateInstance.setAttribute("data-id", this.id);
        this.templateInstance.querySelector(".nh-title").textContent = this.title;
        if (!this.hasIn) this.templateInstance.querySelector(".node-in").style.display = "none";
        if (!this.hasOut) this.templateInstance.querySelector(".node-out").style.display = "none";
        var currentAttributeHtml = this.templateInstance.querySelector(".node-attr").cloneNode(true);
        var attributeList = this.templateInstance.querySelector(".node-attributes")
        this.templateInstance.querySelector(".node-attr").remove();
        this.templateInstance.querySelector(".nh-btn-del").addEventListener("click", () => {
            this.cleanup()
            delete activeNodes[this.id]
            this.templateInstance.remove();
        })
        this.attributes.forEach((attribute, i) => {
            currentAttributeHtml = attribute.make(currentAttributeHtml, attr[i]);
            attributeList.appendChild(currentAttributeHtml);
            if (i < this.attributes.length - 1)
                currentAttributeHtml = currentAttributeHtml.cloneNode(true)

        });
        return this.templateInstance;
    }

}

class VisibleAudioNode extends VisibleNode {
    /**
     * 
     * @param {string} title 
     * @param {...VisibleNodeAttribute} attributes 
     * @param {boolean} hasIn 
     * @param {boolean} hasOut 
     * @param {AudioContext} ctx 
     * @param {Node} template 
     */
    constructor(id, title, hasIn, hasOut, template, ctx, ...attributes) {
        super(id, title, hasIn, hasOut, template, ...attributes)
        /**
         * @type {AudioNode} 
         * */
        this.audioNode = null
        this.ctx = ctx;
        this.stringNodeName = "";
    }

    getDataChannel(n, author, exDat) {
        return null;
    }


    disconnect(node) {
        try {
            if (node instanceof VisibleOutNode)
                this.audioNode.disconnect(this.ctx.destination);
            if (this.audioNode && node.audioNode)
                this.audioNode.disconnect(node.audioNode);

        } catch (error) {
            if (error.name !== 'InvalidAccessError') throw error;
        }
        if (this.connectSvg[node.id]) {
            this.connectSvg[node.id].remove();
            delete this.connectSvg[node.id];
        }
    }


    cleanup() {
        Object.keys(this.connectSvg).forEach((v) => {
            this.connectSvg[v].remove();
            delete this.connectSvg[v]
        })

        Object.values(activeNodes).forEach((v) => {
            v.disconnect(this);
        })
        this.audioNode.disconnect();
        this.audioNode = null;
    }

    connect(svg, other) {
        this.connectSvg[other.id] = svg;
        svg.setAttribute("data-from", this.id)
        svg.setAttribute("data-to", other.id)
        try {
            if (other instanceof VisibleOutNode) {
                this.audioNode.connect(this.ctx.destination);
            }
            else if (other instanceof VisibleAudioNode) this.audioNode.connect(other.audioNode)
        } catch (e) {
            return false;
        }
        return true;

    }

}

class VisibleOutNode extends VisibleNode {
    constructor(template) {
        super("OUT", "Audio Out", true, false, template)
    }

}

class OscillatorShapeAttribute extends VisibleNodeAttribute {
    /**
 * 
 * @param {*} title 
 * @param {*} defaultValue 
 * @param {string} audioParam 
 * @param {AudioContext} ctx
 */
    constructor(title, defaultValue, ctx, oscillator) {
        super(title, defaultValue, defaultValue, ctx)
        this.title = title;
        this.defaultValue = defaultValue;
        this.ctx = ctx;
        this.oscillator = oscillator;
        this.value = defaultValue;
    }

    handleChange(value) {
        this.audioParam = value;
        this.value = value;
        this.oscillator.type = this.audioParam;
    }
}

class TextAttribute extends VisibleNodeAttribute {
    /**
* 
* @param {*} title 
* @param {*} defaultValue 
* @param {string} audioParam 
* @param {AudioContext} ctx
*/
    constructor(title, defaultValue, ctx, audioNode, target) {
        super(title, defaultValue, defaultValue, ctx)
        this.title = title;
        this.defaultValue = defaultValue;
        this.ctx = ctx;
        this.audioNode = audioNode;
        this.value = defaultValue;
        this.target = target;
    }

    handleChange(value) {
        this.audioParam = value;
        this.value = value;
        this.audioNode[this.target] = this.audioParam;
    }
}

class VisibleAudioSourceNode extends VisibleAudioNode {
    constructor(id, template, hasIn, hasOut, title, ctx) {
        super(id, title, hasIn, hasOut, template, ctx)
        this.maxLen = 12;
        this.started = false;
        this.cNodeType = "source"
    }

    make(...attr) {
        var t = super.make(...attr)
        const playBtn = document.createElement("button")
        playBtn.textContent = "Play"
        var b = t.querySelector(".node-main-body")
        b.appendChild(playBtn);
        playBtn.addEventListener("click", () => {
            this.oneShot();
        })
        return t;
    }

    /**
     * 
     * @returns {AudioNode}  
     */
    initAudioSource(nowEnvelope) {

    }


    start() {
        this.started = !this.started
        if (this.started) {
            this.audioNode.start()
        } else {
            this.audioNode.stop()
        }
    }

    oneShot() {
        var osc = this.initAudioSource(true)
        osc.start()
        osc.stop(this.ctx.currentTime + this.maxLen);
        osc.onended = (ev) => {
            osc.disconnect()
        }
    }


}

class VisibleAudioFileNode extends VisibleAudioSourceNode {
    /**
     * 
     * @param {*} id 
     * @param {*} template 
     * @param {AudioContext} ctx 
     */
    constructor(id, template, ctx) {
        super(id, template, true, true, "Audio File", ctx)
        this.audioNode = ctx.createBufferSource();
        this.stringNodeName = "file"
        this.maxLen = 480;
        this.attributes = [
            new AudioFileNodeAttribute("File", this.audioNode, ctx, (v) => {
                this.audioNode = ctx.createBufferSource()
                this.audioNode.buffer = v;
                this.maxLen = this.audioNode.buffer.duration + 0.01;
            })
        ]
    }

    connect(svg, other) {
        var b = true;
        if (other instanceof VisibleTransientAnalyserNode) var b = other.audioConnected();
        if (!b) return false;
        return super.connect(svg, other);
    }


    initAudioSource(nowEnvelope) {
        var an = this.ctx.createBufferSource();
        an.buffer = this.audioNode.buffer;
        an.loop = false;
        for (var v of Object.keys(this.connectSvg)) {
            if (activeNodes[v] instanceof VisibleEnvelopeNode && nowEnvelope) {
                activeNodes[v].triggerCV();

                let clone = Object.assign(Object.create(Object.getPrototypeOf(activeNodes[v])), activeNodes[v])
                clone.audioNode = this.ctx.createGain();
                clone.reInit();
                an.connect(clone.audioNode)
                clone.connections.forEach((v) => {
                    if (v.audioNode)
                        clone.audioNode.connect(v.audioNode);
                    else if (v instanceof VisibleOutNode)
                        clone.audioNode.connect(this.ctx.destination);
                })
                var offsetStacking = 0;
                clone.attributes.forEach((v) => {
                    if (v instanceof EnvelopeAttribute) {
                        v.now(offsetStacking)
                        offsetStacking += v.getOffset();
                    }

                })
            } else if (activeNodes[v] instanceof VisibleOutNode) {
                an.connect(this.ctx.destination);
            } else {
                an.connect(activeNodes[v].audioNode);
            }
        }

        return an;
    }

}

class VisibleWhiteNoiseNode extends VisibleAudioSourceNode {
    /**
     * 
     * @param {*} id 
     * @param {*} template 
     * @param {AudioContext} ctx 
     */
    constructor(id, template, ctx) {
        super(id, template, true, true, "White Noise", ctx)
        this.audioNode = ctx.createBufferSource();
        this.noiseData = new Float32Array(44100 * 5);
        this.noiseBuffer = ctx.createBuffer(1, this.noiseData.length, ctx.sampleRate)
        this.makeNoiseData();
        this.stringNodeName = "noise"
    }

    initAudioSource(nowEnvelope) {
        var noiseData = this.makeNoiseData()
        var buffer = this.ctx.createBuffer(1, this.noiseData.length, this.ctx.sampleRate)
        buffer.getChannelData(0).set(noiseData)
        var an = this.ctx.createBufferSource();
        an.buffer = buffer;
        an.loop = true;

        for (var v of Object.keys(this.connectSvg)) {
            if (activeNodes[v] instanceof VisibleEnvelopeNode && nowEnvelope) {
                activeNodes[v].triggerCV();

                let clone = Object.assign(Object.create(Object.getPrototypeOf(activeNodes[v])), activeNodes[v])
                clone.audioNode = this.ctx.createGain();
                clone.reInit();
                an.connect(clone.audioNode)
                clone.connections.forEach((v) => {
                    if (v.audioNode)
                        clone.audioNode.connect(v.audioNode);
                    else if (v instanceof VisibleOutNode)
                        clone.audioNode.connect(this.ctx.destination);
                })
                var offsetStacking = 0;
                clone.attributes.forEach((v) => {
                    if (v instanceof EnvelopeAttribute) {
                        v.now(offsetStacking)
                        offsetStacking += v.getOffset();
                    }
                })
            }
        }

        return an;
    }

    makeNoiseData() {
        var noiseData = new Float32Array(44100 * 5);
        for (var i = 0, imax = noiseData.length; i < imax; i++) {
            noiseData[i] = Math.random() * 2 - 1;
        }
        return noiseData;
    }


}

class OscillatorFrequencyAttribute extends VisibleNodeAttribute {
    constructor(title, defaultValue, audioParam, ctx, modulator) {
        super(title, defaultValue, audioParam, ctx)
        this.modulator = modulator;
    }

    handleChange(v) {
        return super.handleChange(v);
    }
}

class VisibleOscillatorNode extends VisibleAudioSourceNode {
    /**
     * 
     * @param {*} id 
     * @param {*} template 
     * @param {AudioContext} ctx 
     */
    constructor(id, template, ctx) {
        super(id, template, true, true, "Oscillator Node", ctx)
        this.fmScaling = 1;
        this.portTime = 0.001;
        this.fmFreqScale = this.ctx.createGain();
        this.audioNode = this.initAudioSource(false)
        this.isFM = false;
        this.stringNodeName = "oscillator"
    }

    connect(svg, other) {
        if (!(other instanceof VisibleOscillatorNode))
            return super.connect(svg, other);


        this.connectSvg[other.id] = svg;
        svg.setAttribute("data-from", this.id)
        svg.setAttribute("data-to", other.id)
        this.connectModulator(other)
        return true;
    }


    connectModulator(other) {
        this.isFM = true;

        if (!this.modStarted) {
            this.audioNode = this.initAudioSource(false);
            this.audioNode.connect(this.fmFreqScale);
            this.audioNode.start();
            this.modStarted = true;
        }

        var scale = Math.pow(this.fmScaling, 2.5) * other.audioNode.frequency.value * 8.0;
        this.fmFreqScale.gain.setValueAtTime(scale, this.ctx.currentTime);
        this.fmFreqScale.connect(other.audioNode.frequency);
    }


    disconnect(other) {
        if (!(other instanceof VisibleOscillatorNode)) return super.disconnect(other);
        this.isFM = false;
        try {
            this.fmFreqScale.disconnect();
        } catch (e) { }
        if (this.modStarted) {
            try {
                this.audioNode.disconnect(this.fmFreqScale);
                this.audioNode.stop();
            } catch (e) { }
            this.modStarted = false;
        }
        if (this.connectSvg[other.id]) {
            this.connectSvg[other.id].remove();
            delete this.connectSvg[other.id];
        }
    }


    getModulators() {
        var freqModOscs = Object.values(activeNodes).filter((v) => v instanceof VisibleOscillatorNode && v.isFM && Object.keys(v.connectSvg).indexOf(String(this.id)) != -1)
        if (freqModOscs.length <= 0) freqModOscs.push(null)
        return freqModOscs;
    }

    updateFMScale() {
        const carrierId = Object.keys(this.connectSvg).find(
            id => activeNodes[id] instanceof VisibleOscillatorNode
        );
        const carrier = activeNodes[carrierId];

        const carrierFreq = carrier ? carrier.attributes[0].audioParam.value : 440;
        const scale = Math.pow(this.fmScaling, 2.5) * carrierFreq * 8.0;
        this.fmFreqScale.gain.setValueAtTime(scale, this.ctx.currentTime);
    }


    initAudioSource(nowEnvelope) {
        var an = this.ctx.createOscillator();

        if (this.attributes.length < 2) this.attributes = [
            new OscillatorFrequencyAttribute("Frequency", 440, an.frequency, this.ctx, this.getModulators()[0]),
            new OscillatorShapeAttribute("Type", "sine", this.ctx, an),
            new VisibleNodeAttribute("Detune", 0, an.detune, this.ctx),
            new PlayerNodeAttribute("FM Scaling", 0.5, (v) => {
                this.fmScaling = parseFloat(v);
                this.updateFMScale();
            }),
            new PlayerNodeAttribute("Portamento", 0.001, (v) => {
                this.portTime = v;
            }),
            new PlayerNodeAttribute("Max Length", 12, (v) => {
                this.maxLen = parseFloat(v);
            })

        ]
        else {
            this.attributes[0].audioParam = an.frequency;
            this.attributes[0].modulator = this.getModulators()[0];
            this.attributes[0].handleChange(this.attributes[0].value);
            this.attributes[1].oscillator = an
            this.attributes[1].handleChange(this.attributes[1].value)
            this.attributes[2].audioParam = an.detune
            this.attributes[2].handleChange(this.attributes[2].value, this.portTime)
            this.attributes[3].handleChange(this.attributes[3].value)
        }


        this.getModulators().forEach(mod => {
            if (mod) {
                var scale = Math.pow(mod.fmScaling, 2.5) * an.frequency.value * 8.0;
                mod.fmFreqScale.gain.setValueAtTime(scale, this.ctx.currentTime);
                mod.fmFreqScale.connect(an.frequency);
            }
        });


        for (var v of Object.keys(this.connectSvg)) {
            if (activeNodes[v] instanceof VisibleEnvelopeNode && nowEnvelope && !this.isFM) {
                activeNodes[v].triggerCV();

                let clone = Object.assign(Object.create(Object.getPrototypeOf(activeNodes[v])), activeNodes[v])
                clone.audioNode = this.ctx.createGain();
                clone.reInit();
                an.connect(clone.audioNode)
                clone.connections.forEach((v) => {
                    if (v.audioNode)
                        clone.audioNode.connect(v.audioNode);
                    else if (v instanceof VisibleOutNode)
                        clone.audioNode.connect(this.ctx.destination);
                })
                var offsetStacking = 0;
                clone.attributes.forEach((v) => {
                    if (v instanceof EnvelopeAttribute) {
                        v.now(offsetStacking)
                        offsetStacking += v.getOffset();
                    }
                })
            }
            else if (activeNodes[v].audioNode) {
                if (activeNodes[v].audioNode instanceof OscillatorNode) {
                    if (!this.isFM)
                        this.connectModulator(activeNodes[v]);
                }
                else
                    an.connect(activeNodes[v].audioNode);
            }
            else if (activeNodes[v] instanceof VisibleOutNode) {
                an.connect(this.ctx.destination);
            }
        }
        return an;
    }

    oneShot() {
        if (this.isFM) return;
        super.oneShot()
    }

}

class TimedRepeatVisibleNode extends VisibleAudioNode {
    constructor(id, template, ctx) {
        super(id, "Timed Repeat Node", false, true, template, ctx)
        this.cNodeType = "time";
        this.stringNodeName = "trn"
        this.attributes = [
            new PlayerNodeAttribute("Interval", 500, (v) => {
                Object.entries(this.timeouts).forEach((tm) => {
                    clearInterval(tm[1]);
                    var n = this.makeInterval(activeNodes[tm[0]]);
                    if (n)
                        this.timeouts[tm[0]] = n;
                })
            })
        ]
        this.timeouts = {}
    }

    disconnect(other) {
        clearInterval(this.timeout[other.id]);
        delete this.timeouts[other.id];
        if (this.connectSvg[other.id]) {
            this.connectSvg[other.id].remove();
            delete this.connectSvg[other.id]
        }
    }

    cleanup() {
        Object.keys(this.connectSvg).forEach((v) => {
            this.connectSvg[v].remove();
            delete this.connectSvg[v]
        })

        Object.values(this.timeouts).forEach((v) => clearInterval(v))
        Object.values(activeNodes).forEach((v) => {
            v.disconnect(this);
        })
    }

    getModulationNode(n) {
        return null;
    }



    connect(svg, other) {
        if (!(other instanceof VisibleAudioSourceNode)) return false;
        this.connectSvg[other.id] = svg;
        svg.setAttribute("data-from", this.id)
        svg.setAttribute("data-to", other.id)
        svg.addEventListener("click", (ev) => {
        })
        this.timeouts[other.id] = this.makeInterval(other);
    }

    makeInterval(other) {
        if (!other) return null;
        return setInterval(() => {
            other.oneShot()
        }, this.attributes[0].value)
    }

}


class VisibleSyncedNode extends VisibleAudioSourceNode {
    constructor(id, template, hasIn, hasOut, title, ctx) {
        super(id, template, hasIn, hasOut, title, ctx);
    }

    beat(resolution, beat) { }
}


class VisibleChanceNode extends VisibleSyncedNode {
    constructor(id, template, ctx) {
        super(id, "Chance", true, true, template, ctx);
        this.cNodeType = "time";
        this.stringNodeName = "chance";
        this.chance = 0.5;
        this.attributes = [
            new PlayerNodeAttribute("Chance", 0.5, (v) => {
                this.chance = v;
            })
        ]
        this.oscillators = [];
    }

    disconnect(other) {
        this.oscillators = this.oscillators.filter((v) => v.id != other.id)
        if (this.connectSvg[other.id]) {
            this.connectSvg[other.id].remove();
            delete this.connectSvg[other.id]
        }
    }

    cleanup() {
        Object.keys(this.connectSvg).forEach((v) => {
            this.connectSvg[v].remove();
            delete this.connectSvg[v]
        })
        Object.values(activeNodes).forEach((v) => {
            v.disconnect(this);
        })
        this.oscillators = [];
    }


    connect(svg, other) {
        if (!(other instanceof VisibleAudioSourceNode)) return false;
        this.connectSvg[other.id] = svg;
        svg.setAttribute("data-from", this.id)
        svg.setAttribute("data-to", other.id)
        svg.addEventListener("click", (ev) => {
        })
        this.oscillators.push(other);
    }

    beat(resolution, beat) {
        if (Math.random() > this.chance) {
            this.oscillators.forEach((v) => v.oneShot())
        }
    }
}


class VisibleCellNode extends VisibleSyncedNode {
    constructor(id, template, ctx) {
        super(id, "Cell", true, true, template, ctx)
        this.cNodeType = "time";
        this.offset = 0;
        this.attributes = [
            new PlayerNodeAttribute("Offset", 0, (v) => {
                this.offset = v;
            })
        ]
        this.stringNodeName = "cell"
        this.oscillators = []
    }

    disconnect(other) {
        this.oscillators = this.oscillators.filter((v) => v.id != other.id)
        if (this.connectSvg[other.id]) {
            this.connectSvg[other.id].remove();
            delete this.connectSvg[other.id]
        }
    }

    cleanup() {
        Object.keys(this.connectSvg).forEach((v) => {
            this.connectSvg[v].remove();
            delete this.connectSvg[v]
        })
        Object.values(activeNodes).forEach((v) => {
            v.disconnect(this);
        })
        this.oscillators = [];
    }

    connect(svg, other) {
        if (!(other instanceof VisibleAudioSourceNode)) return false;
        this.connectSvg[other.id] = svg;
        svg.setAttribute("data-from", this.id)
        svg.setAttribute("data-to", other.id)
        svg.addEventListener("click", (ev) => {
        })
        this.oscillators.push(other);
    }

    beat(resolution, beat) {
        if (beat % resolution == this.offset) {
            this.oscillators.forEach((osc) => osc.oneShot())
        }

    }

}



class VisibleDummyBeatNode extends VisibleSyncedNode {
    constructor(id, template, ctx) {
        super(id, "Beat Dummy Node", true, true, template, ctx)
        this.cNodeType = "time";
        this.sequence = [];
        this.attributes = [
            new PlayerNodeAttribute("Sequence", 0, (v) => {
                this.sequence = v.split(".").map((v) => parseFloat(v));
            })
        ]
        this.stringNodeName = "bdummy"
        this.currentBeat = 0;
    }

    disconnect() {
    }

    getDataChannel(a, b, c) {
        return this.sequence[this.currentBeat]
    }

    cleanup() {
        Object.keys(this.connectSvg).forEach((v) => {
            this.connectSvg[v].remove();
            delete this.connectSvg[v]
        })
    }

    connect(svg, other) {
        return false;
    }

    beat(resolution, beat) {
        this.currentBeat = beat % resolution;

    }

}



class VisibleSequenceNode extends VisibleSyncedNode {
    constructor(id, template, ctx) {
        super(id, "Sequence Node", true, true, template, ctx)
        this.cNodeType = "time";
        this.sequence = [];
        this.attributes = [
            new PlayerNodeAttribute("Sequence", 0, (v) => {
                this.sequence = v.split("").map((v) => parseInt(v) == 1);
            })
        ]
        this.stringNodeName = "sequence"
        this.oscillators = []
    }

    disconnect(other) {
        this.oscillators = this.oscillators.filter((v) => v.id != other.id)
        if (this.connectSvg[other.id]) {
            this.connectSvg[other.id].remove();
            delete this.connectSvg[other.id]
        }

    }

    cleanup() {
        Object.keys(this.connectSvg).forEach((v) => {
            this.connectSvg[v].remove();
            delete this.connectSvg[v]
        })
        Object.values(activeNodes).forEach((v) => {
            v.disconnect(this);
        })
        this.osc = []
    }

    connect(svg, other) {
        if (!(other instanceof VisibleAudioSourceNode)) return false;
        this.connectSvg[other.id] = svg;
        svg.setAttribute("data-from", this.id)
        svg.setAttribute("data-to", other.id)
        svg.addEventListener("click", (ev) => {
        })
        this.oscillators.push(other);
    }

    beat(resolution, beat) {
        if (this.sequence[beat % resolution]) {
            this.oscillators.forEach((osc) => osc.oneShot())
        }

    }

}


class VisibleMultiSequenceNode extends VisibleSyncedNode {
    constructor(id, template, ctx) {
        super(id, "Multi Sequence", true, true, template, ctx)
        this.cNodeType = "time";
        this.sequence = [];
        this.attributes = [
            new PlayerNodeAttribute("Sequence", 0, (v) => {
                this.sequence = v.split("").map((v) => parseInt(v));
            })
        ]
        this.stringNodeName = "msequence"
        this.oscillators = []
    }

    disconnect(other) {
        this.oscillators = this.oscillators.filter((v) => v.id != other.id)
        if (this.connectSvg[other.id]) {
            this.connectSvg[other.id].remove();
            delete this.connectSvg[other.id]
        }

    }

    cleanup() {
        Object.keys(this.connectSvg).forEach((v) => {
            this.connectSvg[v].remove();
            delete this.connectSvg[v]
        })
        Object.values(activeNodes).forEach((v) => {
            v.disconnect(this);
        })
        this.osc = []
    }

    connect(svg, other) {
        if (!(other instanceof VisibleAudioSourceNode)) return false;
        this.connectSvg[other.id] = svg;
        svg.setAttribute("data-from", this.id)
        svg.setAttribute("data-to", other.id)
        svg.addEventListener("click", (ev) => {
        })
        this.oscillators.push(other);
    }

    beat(resolution, beat) {
        var seq = this.sequence[beat % resolution];
        if (seq != 0 && this.oscillators[seq - 1]) {
            this.oscillators[seq - 1].oneShot()
        }

    }

}




function getPortCoords(nodeEl, selector) {
    const btn = nodeEl.querySelector(selector);
    const rect = btn.getBoundingClientRect();
    return {
        x: rect.left + rect.width / 2 + window.scrollX,
        y: rect.top + rect.height / 2 + window.scrollY
    };
}

function updateNodeConnections(nodeEl) {
    const nodeId = nodeEl.getAttribute("data-id");

    const outLines = document.querySelectorAll(`line[data-from="${nodeId}"]`);
    if (outLines.length > 0) {
        const outPos = getPortCoords(nodeEl, ".node-out-btn");
        outLines.forEach(line => {
            line.setAttribute("x1", outPos.x);
            line.setAttribute("y1", outPos.y);
        });
    }

    const inLines = document.querySelectorAll(`line[data-to="${nodeId}"]`);
    if (inLines.length > 0) {
        const inPos = getPortCoords(nodeEl, ".node-in-btn");
        inLines.forEach(line => {
            line.setAttribute("x2", inPos.x);
            line.setAttribute("y2", inPos.y);
        });
    }
}



class DummyTimingNode extends VisibleAudioNode {
    constructor(id, template, ctx) {
        super(id, "Dummy Timing Node", false, false, template, ctx)
        this.cNodeType = "time"
        this.stringNodeName = "dummy"
        this.hz = 1;
        this.attributes = [
            new PlayerNodeAttribute("Hz", 1, (v) => {
                this.hz = v;
            })
        ]
    }

    connect(n) {
        return false;
    }

    getDataChannel(n, author, exDat) {
        var nw = performance.now() / 1000;
        var hz = 1 / parseFloat(this.hz);
        switch (n) {
            default:
            case 0:
            case 1:
                var v = (n + Math.sin(nw * ((2 * Math.PI) / hz))) / (n + 1);
                return v;
            case 2:
            case 3:
                var i = n - 2;
                var v = (i + Math.cos(nw * ((2 * Math.PI) / hz))) / (i + 1);
                return v;
        }
    }
}

class VisibleBPMNode extends VisibleAudioNode {
    constructor(id, template, ctx) {
        super(id, "BPM Node", true, true, template, ctx)
        this.cNodeType = "time";
        this.bpm = 140;
        this.resolution = 1;
        this.attributes = [
            new PlayerNodeAttribute("BPM", 140, (v) => {
                this.startOffset = performance.now()
                this.beat = 0;

            }),
            new PlayerNodeAttribute("Resolution", 1, (v) => {
                this.startOffset = performance.now()
                this.beat = 0;
            })
        ]
        this.stringNodeName = "bpm"
        this.timeout = null;
        this.cells = []
        this.started = false;
        this.beat = 0;
        this.startOffset = performance.now();
    }

    getDataChannel(n, author, exDat) {
        switch (n) {
            case 0:
                return this.computeDelay();
            case 1:
                return this.beat;
            case 2:
                return this.beat % this.attributes[1].value;
            case 3:
                return ((performance.now() - this.startOffset) % (this.computeDelay() * this.attributes[1].value)) / this.computeDelay() * this.attributes[1].value;

        }
    }

    computeDelay() {
        return Math.floor((60 / this.attributes[0].value) * 1000)
    }

    /**
     * 
     * @param {DOMHighResTimeStamp} ts 
     */
    initLoop(ts) {
        var delay = this.computeDelay();
        var beatTime = this.startOffset + delay * this.beat;
        if (ts > beatTime) {
            this.cells.sort((a, b) => {
                var abd = a instanceof VisibleDummyBeatNode;
                var bbd = b instanceof VisibleDummyBeatNode;
                if (abd && !bbd) return 1;
                else if (bbd && !abd) return -1;
                else return 0;
            }).forEach((v) => v.beat(this.attributes[1].value, this.beat))
            this.beat++;
        }
        if (this.started)
            window.requestAnimationFrame((ts) => this.initLoop(ts))
    }

    disconnect(other) {
        this.cells = this.cells.filter((v) => v.id != other.id)
        if (this.connectSvg[other.id]) {
            this.connectSvg[other.id].remove();
            delete this.connectSvg[other.id]
        }
    }

    cleanup() {
        Object.keys(this.connectSvg).forEach((v) => {
            this.connectSvg[v].remove();
            delete this.connectSvg[v]
        })
        Object.values(activeNodes).forEach((v) => {
            v.disconnect(this);
        })
        this.started = false;
    }

    connect(svg, other) {
        if (!(other instanceof VisibleSyncedNode)) return false;
        this.connectSvg[other.id] = svg;
        svg.setAttribute("data-from", this.id)
        svg.setAttribute("data-to", other.id)
        svg.addEventListener("click", (ev) => {
        })
        this.cells.push(other);
        if (!this.started) {
            this.started = true;
            window.requestAnimationFrame((ts) => this.initLoop(ts))
        }
    }
}

class EnvelopeAttribute extends VisibleNodeAttribute {
    now(offset) {
        var v = parseFloat(this.value);
        if (offset == 0) {
            this.audioParam.setValueAtTime(0.0001, this.ctx.currentTime);
        }
        if (this.value && !isNaN(v)) {
            var playtime = this.ctx.currentTime + v + offset;
            if (typeof this.getGain === "function")
                this.audioParam.exponentialRampToValueAtTime(this.getGain(), playtime);
            else
                this.audioParam.exponentialRampToValueAtTime(this.getGain, playtime);

        }
    }

    getOffset() {
        return parseFloat(this.value);
    }

    constructor(title, defaultValue, audioParam, ctx, getGain, an, isLast) {
        super(title, defaultValue, audioParam, ctx)
        this.getGain = getGain;
        this.value = defaultValue;
        this.an = an;
        this.isLast = isLast

    }

    handleChange(value) {
        this.value = value;
    }
}

class VisibleEnvelopeNode extends VisibleAudioNode {
    constructor(id, template, ctx) {
        super(id, "Envelope Node", true, true, template, ctx)
        this.audioNode = this.ctx.createGain()
        this.envelope = true;
        this.connections = []
        this.stringNodeName = "envelope"
        this.cvSource = this.ctx.createConstantSource();
        this.cvSource.offset.value = 1;
        this.cvSource.start();

        this.cvGain = this.ctx.createGain();
        this.cvGain.gain.value = 0;
        this.cvSource.connect(this.cvGain);

        this.ctx = ctx;
        this.isKCoded = false;
        this.decay = 0.1;
        this.sustain = 1;
        this.attributes = [
            new EnvelopeAttribute("Attack (s)", 0.05, this.audioNode.gain, ctx, () => 1, this.audioNode, false),
            new EnvelopeAttribute("Decay (s)", 0.1, this.audioNode.gain, ctx, this.getGain.bind(this), this.audioNode, false),
            new PlayerNodeAttribute("Sustain", 1, (v) => this.sustain = v),
            new EnvelopeAttribute("Release (s)", 0.15, this.audioNode.gain, ctx, () => 0.000001, this.audioNode, true),
        ]
        this.modifyingAudioParams = []

    }

    getGain() {
        return this.sustain;
    }



    disconnect(v) {
        this.connections = this.connections.filter((v2) => v.id != v2.id);
        super.disconnect(v);
    }

    cleanup() {
        this.cvSource.stop();
        this.cvGain.disconnect();
        this.cvSource.disconnect();
        super.cleanup();
    }

    getModulationNode(n) {
        if (n === 0) return this.cvGain;
        return null;
    }


    triggerCV() {
        // ADSR
        const attack = parseFloat(this.attributes[0].value) || 0.0001;
        const decay = parseFloat(this.attributes[2].value) || 0.001;
        const sustain = parseFloat(this.sustain) || 1;
        const release = parseFloat(this.attributes[3].value) || 0.0001;
        const now = this.ctx.currentTime;

        this.cvGain.gain.cancelScheduledValues(now);
        this.cvGain.gain.setValueAtTime(0.0001, now);
        this.cvGain.gain.exponentialRampToValueAtTime(1, now + attack);
        this.cvGain.gain.exponentialRampToValueAtTime(sustain, now + attack + decay);
        this.cvGain.gain.exponentialRampToValueAtTime(0.0001, now + attack + decay + release);
    }


    /**
     * 
     * @param {AudioParam} audioParam 
     * @param {*} exDat 
     * @param {*} an 
     */



    getDataChannel(n, author, exDat) {

        switch (n) {
            case 0:
                return this.audioNode.gain.value
        }
    }

    reInit() {
        this.attributes = [
            new EnvelopeAttribute("Attack (s)", this.attributes[0].value, this.audioNode.gain, this.ctx, () => 1, this.audioNode, false),
            new EnvelopeAttribute("Decay (s)", this.attributes[1].value, this.audioNode.gain, this.ctx, this.getGain.bind(this), this.audioNode, false),
            new PlayerNodeAttribute("Sustain", this.attributes[2].value, (v) => this.sustain = v),
            new EnvelopeAttribute("Release (s)", this.attributes[3].value, this.audioNode.gain, this.ctx, () => 0.000001, this.audioNode, true),
        ]

    }

    connect(svg, other) {
        if (other instanceof VisibleOscillatorNode) {
            alert("Envelopes must come after oscillators..");
            return;
        }
        super.connect(svg, other)
        this.connections.push(other);
    }
}

class VisibleGainNode extends VisibleAudioNode {

    constructor(id, template, ctx) {
        super(id, "Gain Node", true, true, template, ctx)
        this.audioNode = this.ctx.createGain()
        this.attributes = [
            new VisibleNodeAttribute("Gain", 1, this.audioNode.gain, ctx)
        ]
        this.stringNodeName = "gain"
    }
}

class VisibleConvolverNode extends VisibleAudioNode {
    /**
     * 
     * @param {*} id 
     * @param {*} template 
     * @param {*} ctx 
     */
    constructor(id, template, ctx) {
        super(id, "Convolver Node", true, true, template, ctx);
        this.audioNode = this.ctx.createConvolver()

        this.attributes = [
            new AudioFileNodeAttribute("Impulse Response", this.audioNode, ctx)
        ]
        this.stringNodeName = "convolver";
    }
}

class RecordButtonAttribute extends PlayerNodeAttribute {
    constructor(title, defaultValue, cb) {
        super(title, defaultValue, cb)
    }

    make(currentAttributeHtml) {
        currentAttributeHtml.querySelector(".node-attr-title").textContent = this.title;
        var inputEl = currentAttributeHtml.querySelector(".node-attr-input")
        inputEl.remove();
        const playBtn = document.createElement("button")
        playBtn.textContent = "Start"
        currentAttributeHtml.appendChild(playBtn);
        playBtn.addEventListener("click", () => {
            this.cb(playBtn);
        })

        return currentAttributeHtml;

    }

    handleChange(value) {
        super.handleChange(value)
    }
}

class VisibleRecordingNode extends VisibleAudioNode {
    constructor(id, template, ctx) {
        super(id, "Recording Node", true, false, template, ctx);
        this.stringNodeName = "recorder"
        this.started = false;
        this.chunks = []
        this.attributes = [
            new RecordButtonAttribute("Record", 0, (playBtn) => {
                if (!this.started) {
                    playBtn.textContent = "Stop"
                    this.chunks = []
                    this.started = true;
                    this.mr.start()
                }
                else {
                    playBtn.textContent = "Start"
                    this.started = false;
                    this.mr.stop()
                }
            })
        ]
        this.audioNode = this.ctx.createMediaStreamDestination();
        this.mr = new MediaRecorder(this.audioNode.stream)
        this.mr.addEventListener("dataavailable", (ev) => {
            this.chunks.push(ev.data)
        })
        this.mr.addEventListener("stop", (ev) => {
            const blob = new Blob(this.chunks, { type: 'audio/ogg;codecs=opus' })
            const audioUrl = URL.createObjectURL(blob)
            var xp = document.createElement("a")
            xp.href = audioUrl;
            xp.target = "_blank"
            xp.click();
        })

    }



}

class VisibleCompressorNode extends VisibleAudioNode {
    constructor(id, template, ctx) {
        super(id, "Compressor Node", true, true, template, ctx)
        this.audioNode = this.ctx.createDynamicsCompressor();
        this.attributes = [
            new VisibleNodeAttribute("Attack", 0.003, this.audioNode.attack, ctx),
            new VisibleNodeAttribute("Release", 0.25, this.audioNode.release, ctx),
            new VisibleNodeAttribute("Ratio", 12, this.audioNode.ratio, ctx),
            new VisibleNodeAttribute("Knee", 30, this.audioNode.knee, ctx),
            new VisibleNodeAttribute("Threshold", -24, this.audioNode.threshold, ctx)
        ]
        this.stringNodeName = "compressor"
    }
}

class VisibleWaveshaperNode extends VisibleAudioNode {
    constructor(id, template, ctx) {
        super(id, "Waveshaper Node", true, true, template, ctx)
        this.audioNode = this.ctx.createWaveShaper();
        this.curves = {}
        this.intensityCV = this.ctx.createConstantSource();
        this.intensityCV.start()
        this.attributes = [
            new PlayerNodeAttribute("Shape", "sinfold", (v) => {
                this.setCurve()
            }),
            new VisibleNodeAttribute("Drive", 1, this.intensityCV.offset, ctx, (v) => {
                this.setCurve(v)
            })
        ]
        this.stringNodeName = "waveshaper"
    }

    setCurve(intesnity = Infinity) {
        if (intesnity == Infinity) intesnity = this.intensityCV.offset;

        switch (this.attributes[0].value) {
            case "sin":
                this.audioNode.curve = this.getSinfoldCurve(intesnity);
                break;
            case "clip":
                this.audioNode.curve = this.getClipCurve(intesnity)
                break
            case "analog":
                this.audioNode.curve = this.getAnalogCurve(intesnity)
                break
            default:
            case "tanh":
                this.audioNode.curve = this.getTanhCurve(intesnity)
                break
        }
    }

    cleanup() {
        this.intensityCV.stop()
        this.intensityCV.disconnect();
        this.intensityCV = null;
        super.cleanup();
    }

    getSinfoldCurve(d) {
        const curve = new Float32Array(44100);
        for (let i = 0; i < 44100; ++i) {
            const x = (i * 2) / 44100 - 1;
            curve[i] = Math.sin(x * Math.PI * d);
        }
        return curve;
    }

    getAnalogCurve(d) {
        const curve = new Float32Array(44100);
        const deg = Math.PI / 180;
        for (let i = 0; i < 44100; ++i) {
            const x = (i * 2) / 44100 - 1;
            curve[i] = ((3 + d) * x * 20 * deg) / (Math.PI + d * Math.abs(x));
        }
        return curve;
    }

    getTanhCurve(d) {
        const curve = new Float32Array(44100);
        for (let i = 0; i < 44100; ++i) {
            const x = (i * 2) / 44100 - 1;
            curve[i] = Math.tanh(d * x);
        }
        return curve;
    }

    getClipCurve(d) {
        const n_samples = 44100;
        const curve = new Float32Array(n_samples);
        for (let i = 0; i < n_samples; ++i) {
            const x = (i * 2) / n_samples - 1;
            if (x > d) curve[i] = d;
            else if (x < -d) curve[i] = -d;
            else curve[i] = x;
        }
        return curve;
    }
}


class VisibleTransientAnalyserNode extends VisibleAudioNode {
    constructor(id, template, ctx) {
        super(id, "Transient Analyser", true, true, template, ctx)
        this.audioNode = this.ctx.createBiquadFilter();
        this.analyser = this.ctx.createAnalyser();
        this.audioNode.type = 'lowpass'
        this.audioNode.frequency.value = 150;
        this.connected = false;
        this.average = 0;
        this.lastOnset = 0;
        this.threshold = 1.5;
        this.tpb = 4;
        this.settleCount = 3;
        this.bpmMulti = 1;
        this.realignmentCount = 16;
        this.beatCounter = 0;
        this.attributes = [
            new PlayerNodeAttribute("Threshold", 1.5, (v) => this.threshold = v),
            new PlayerNodeAttribute("Filter Freq", 150, (v) => this.audioNode.frequency.value = v),
            new PlayerNodeAttribute("Transient/bar", 4, (v) => this.tpb = v),
            new PlayerNodeAttribute("Settle Count", 3, (v) => this.settleCount = v),
            new PlayerNodeAttribute("BPM Multi", 1, (v) => this.bpmMulti = v),
            new PlayerNodeAttribute("Realignment Count", 16, (v) => this.realignmentCount = v)
        ]
        this.audioSources = [];
        this.samples = new Float32Array(this.analyser.frequencyBinCount);
        this.stringNodeName = "transient"
        this.transientTimes = []
        this.averageBpm = 0;
        this.bpm = 140;
        this.delay = 0;
        this.bpmSettled = false;
        this.bpmCounts = {}
        this.bpmNodes = []
    }


    getDataChannel(a, b, c) {
        switch (a) {
            default:
            case 0:
                return Math.floor(this.averageBpm) * this.bpmMulti;
            case 1:
                return this.delay;
        }
    }

    getBpm() {
        if (this.bpmSettled) {
            this.beatCounter++;
            if (this.beatCounter > this.realignmentCount) {
                if (this.bpmMulti != 0)
                    this.bpmNodes.forEach((b) => b.attributes[0].handleChange(Math.floor(this.averageBpm)));
                else
                    this.bpmNodes.forEach((b) => b.attributes[0].handleChange(b.attributes[0].value));

                this.beatCounter = 0;
            }
            return Math.floor(this.averageBpm);
        }
        var delay = (this.transientTimes[this.tpb - 1] - this.transientTimes[0])
        var bpm = (60000 * 3) / delay;
        this.delay = delay;
        this.bpm = bpm;
        this.averageBpm = this.bpm * 0.8 + this.averageBpm * 0.2;
        if (this.bpmMulti != 0)
            this.bpmNodes.forEach((b) => b.attributes[0].handleChange(Math.floor(this.averageBpm)));
        else
            this.bpmNodes.forEach((b) => b.attributes[0].handleChange(b.attribute[0].value));
        var x = this.bpmCounts[`${Math.floor(this.averageBpm)}`];
        if (!x) this.bpmCounts[`${Math.floor(this.averageBpm)}`] = 1
        else this.bpmCounts[`${Math.floor(this.averageBpm)}`] = x + 1;
        if (x + 1 >= this.settleCount) {
            this.bpmSettled = true;
            this.averageBpm = this.bpm * 0.8 + this.averageBpm * 0.2;
        }
        return Math.floor(this.averageBpm);
    }

    analysisLoop(time) {
        this.analyser.getFloatTimeDomainData(this.samples);
        let sum = this.samples.reduce((a, b) => a += b * b, 0);
        const energy = Math.sqrt(sum / this.samples.length);
        if (this.average >= Infinity) this.average = energy;
        if (energy > this.average * this.threshold && energy > 0.02 && time - this.lastOnset > 250) {
            this.lastOnset = time;
            this.audioSources.forEach((b) => {
                b.oneShot();
            })
            if (this.transientTimes.length >= this.tpb) {
                console.log(this.getBpm());
                this.transientTimes = []
            }
            this.transientTimes.push(time);
        }
        this.average = this.average * 0.95 + energy * 0.05;
        window.requestAnimationFrame((t) => this.analysisLoop(t));
    }

    /**
     * 
     * @param {VisibleAudioFileNode} audioNode 
     */
    audioConnected() {
        if (this.connected) return false;
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 1024;
        this.samples = new Float32Array(this.analyser.frequencyBinCount);
        this.connected = true;
        this.audioNode.connect(this.analyser)
        window.requestAnimationFrame((t) => this.analysisLoop(t))
        return true;
    }


    connect(svg, other) {
        if (!(other instanceof VisibleAudioSourceNode) && !(other instanceof VisibleBPMNode)) return false;
        this.connectSvg[other.id] = svg;
        svg.setAttribute("data-from", this.id)
        svg.setAttribute("data-to", other.id)
        if (other instanceof VisibleAudioSourceNode)
            this.audioSources.push(other);
        else
            this.bpmNodes.push(other);
        return true;
    }

    disconnect(f) {
        this.audioSources = this.audioSources.filter((v) => v.id != f.id);
        if (this.connectSvg[f.id]) {
            this.connectSvg[f.id].remove();
            delete this.connectSvg[f.id];
        }

    }

    cleanup() {

    }




}


class VisibleFilterNode extends VisibleAudioNode {

    constructor(id, template, ctx) {
        super(id, "Filter Node", true, true, template, ctx)
        this.audioNode = this.ctx.createBiquadFilter()
        this.attributes = [
            new TextAttribute("Type", "lowpass", ctx, this.audioNode, "type"),
            new VisibleNodeAttribute("Frequency", 1000, this.audioNode.frequency, ctx),
            new VisibleNodeAttribute("Q", 0, this.audioNode.Q, ctx)
        ]
        this.stringNodeName = "filter"
    }
}

class VisibleDelayNode extends VisibleAudioNode {

    constructor(id, template, ctx) {
        super(id, "Delay Node", true, true, template, ctx);
        this.audioNode = this.ctx.createDelay()
        this.audioNode.delayTime.setValueAtTime(0.1, this.ctx.currentTime);
        this.attributes = [
            new VisibleNodeAttribute("Delay", 0.1, this.audioNode.delayTime, ctx)
        ]
        this.stringNodeName = "delay"
    }
}

/**
 * @param {VisibleAudioNode} node 
 */
function serializeNode(node, idMap) {
    var json = {};
    json["type"] = node.stringNodeName;
    json["attributes"] = node.attributes.map((attr) => attr.serialze(idMap));
    json["connections"] = Object.keys(node.connectSvg).map(
        (targetId) => idMap[targetId] || targetId
    );
    json["id"] = idMap[node.id];
    return json;
}

function serializeAllNodes() {
    var json = { "nodes": [] };
    var idMap = {};

    Object.values(activeNodes).forEach((v) => {
        if (v.id != "OUT") {
            idMap[v.id] = Math.random().toString(36).slice(2);
        }
    });

    Object.values(activeNodes).forEach((v) => {
        if (v.id != "OUT") {
            json.nodes.push(serializeNode(v, idMap));
        }
    });

    return json;
}

function deserializeNode(nodeJson, nodeTemplate, audioCtx, nodeContainer, leftOffset = 0, topOffset = 0) {
    var { id, type, attributes } = nodeJson;
    var uuid = id;

    switch (type) {
        case "oscillator":
            activeNodes[uuid] = new VisibleOscillatorNode(uuid, nodeTemplate, audioCtx);
            break;
        case "gain":
            activeNodes[uuid] = new VisibleGainNode(uuid, nodeTemplate, audioCtx);
            break;
        case "envelope":
            activeNodes[uuid] = new VisibleEnvelopeNode(uuid, nodeTemplate, audioCtx);
            break;
        case "trn":
            activeNodes[uuid] = new TimedRepeatVisibleNode(uuid, nodeTemplate, audioCtx);
            break;
        case "filter":
            activeNodes[uuid] = new VisibleFilterNode(uuid, nodeTemplate, audioCtx);
            break;
        case "bpm":
            activeNodes[uuid] = new VisibleBPMNode(uuid, nodeTemplate, audioCtx);
            break;
        case "cell":
            activeNodes[uuid] = new VisibleCellNode(uuid, nodeTemplate, audioCtx);
            break;
        case "delay":
            activeNodes[uuid] = new VisibleDelayNode(uuid, nodeTemplate, audioCtx);
            break;
        case "noise":
            activeNodes[uuid] = new VisibleWhiteNoiseNode(uuid, nodeTemplate, audioCtx);
            break;
        case "file":
            activeNodes[uuid] = new VisibleAudioFileNode(uuid, nodeTemplate, audioCtx);
            break;
        case "convolver":
            activeNodes[uuid] = new VisibleConvolverNode(uuid, nodeTemplate, audioCtx);
            break;
        case "compressor":
            activeNodes[uuid] = new VisibleCompressorNode(uuid, nodeTemplate, audioCtx);
            break;
        case "waveshaper":
            activeNodes[uuid] = new VisibleWaveshaperNode(uuid, nodeTemplate, audioCtx);
            break;
        case "sequence":
            activeNodes[uuid] = new VisibleSequenceNode(uuid, nodeTemplate, audioCtx);
            break;
        case "bdummy":
            activeNodes[uuid] = new VisibleDummyBeatNode(uuid, nodeTemplate, audioCtx);
            break;
        case "msequence":
            activeNodes[uuid] = new VisibleMultiSequenceNode(uuid, nodeTemplate, audioCtx);
            break;
        case "dummy":
            activeNodes[uuid] = new DummyTimingNode(uuid, nodeTemplate, audioCtx);
            break;
        case "transient":
            activeNodes[uuid] = new VisibleTransientAnalyserNode(uuid, nodeTemplate, audioCtx);
            break;
        case "recorder":
            activeNodes[uuid] = new VisibleRecordingNode(uuid, nodeTemplate, audioCtx);
            break;
        case "chance":
            activeNodes[uuid] = new VisibleChanceNode(uuid, nodeTemplate, audioCtx);
            break;
        default:
            break;
    }

    attributes.forEach((attr, i) => {
        activeNodes[uuid].attributes[i].handleChange(attr);
    });

    var nd = activeNodes[uuid].make(...attributes);
    nodeContainer.appendChild(nd);
    nd.style.left = leftOffset + "px";
    nd.style.top = topOffset + "px"
    var newLo = leftOffset + nd.getBoundingClientRect().width;
    var newTop = topOffset
    if (newLo > 1300) {
        newTop += 100;
        newLo = 0;
    };
    return [nd, newLo, newTop];
}

function connectDeserializedNode(nodeJson, nd, csvgc, svgParent) {
    var { id, connections } = nodeJson;
    var uuid = id;

    var a = parseFloat(nd.style.left.replace("px", "") || "0");
    var a2 = parseFloat(nd.style.top.replace("px", "") || "0");
    if (isNaN(a)) a = 0;
    if (isNaN(a2)) a2 = 0;

    connections.forEach((con) => {
        if (con != "OUT" && activeNodes[con]) {
            var connectorSvgClone = csvgc.cloneNode(true);
            var b = activeNodes[uuid].connect(connectorSvgClone, activeNodes[con]);
            if (b || b === undefined) {
                connectorSvgClone.setAttribute("data-from", uuid);
                connectorSvgClone.setAttribute("data-to", con);
                connectorSvgClone.setAttribute("x2", a);
                connectorSvgClone.setAttribute("y2", a2);

                svgParent.appendChild(connectorSvgClone);
            }
        }
    });
}

function deserializeAllNodes(nodes, nodeTemplate, audioCtx, connectorSvgTemplate, svgParent, nodeContainer) {
    var createdElements = {};
    var lo = 0, to = 0;
    nodes.forEach((node) => {
        var x = deserializeNode(node, nodeTemplate, audioCtx, nodeContainer, lo, to);
        createdElements[node.id] = x[0];
        lo = x[1];
        to = x[2];
    });

    nodes.forEach((node) => {
        connectDeserializedNode(node, createdElements[node.id], connectorSvgTemplate, svgParent);
    });
}

var heldNode = null;
var heldOffset = { x: 0, y: 0 }

var heldConnector = null;
var connectorSvg = null;

document.addEventListener("mousemove", (ev) => {
    if (heldNode) {
        heldNode.style.left = (ev.clientX - heldOffset.x) + "px"
        heldNode.style.top = (ev.clientY - heldOffset.y) + "px"
        updateNodeConnections(heldNode);
    }
    if (heldConnector) {
        connectorSvg.setAttribute("x2", ev.clientX)
        connectorSvg.setAttribute("y2", ev.clientY)
    }
})

document.addEventListener("click", (ev) => {
    if (!audioCtx) audioCtx = new AudioContext();

    if (heldNode) {
        heldNode = null;
        return;
    }
    if (!connectorSvg) connectorSvg = document.getElementById("connector")

    const header = ev.target.closest(".node-header")
    const button = ev.target.closest(".nh-btn") || ev.target.classList.contains("nh-btn")
    if (button) return;
    if (header && !heldConnector) {
        heldNode = header.parentElement;
        heldOffset = {
            x: ev.clientX - (parseFloat(heldNode.style.left.replace("px", "")) | 0),
            y: ev.clientY - (parseFloat(heldNode.style.top.replace("px", "")) | 0)
        }
    }

    if (ev.target.classList.contains("node-out-btn") && !heldNode && !heldConnector) {
        const nd = ev.target.parentElement.parentElement.parentElement;
        const ndid = nd.getAttribute("data-id")
        heldConnector = ndid;
        connectorSvg.style.display = "block";
        connectorSvg.setAttribute("x1", ev.target.offsetLeft + (parseFloat(nd.style.left.replace("px", "")) | 0))
        connectorSvg.setAttribute("y1", ev.target.offsetTop + (parseFloat(nd.style.top.replace("px", "")) | 0))
    } else if (ev.target.classList.contains("node-in-btn") && heldConnector) {
        const nd = ev.target.parentElement.parentElement.parentElement;
        var connection = connectorSvg.cloneNode(true);
        connection.id = "";
        var a = parseFloat(nd.style.left.replace("px", ""))
        if (activeNodes[heldConnector].connect) {
            var i = nd.getAttribute("data-id");
            var b = activeNodes[heldConnector].connect(connection, activeNodes[i]);
            if (b || b === undefined) {
                connection.setAttribute("x2", a + ev.target.offsetLeft)
                connection.setAttribute("y2", parseFloat(nd.style.top.replace("px", "")) + ev.target.offsetTop)

                connectorSvg.parentElement.appendChild(connection);
                connectorSvg.style.display = "none";
                heldConnector = null;
            }

        }

    }
})

document.addEventListener("contextmenu", (ev) => {
    if (heldConnector) {
        heldConnector = null;
        connectorSvg.style.display = "none";
    } else if (ev.target.classList.contains("node-out-btn")) {
        const nd = ev.target.parentElement.parentElement.parentElement;
        const nodeId = nd.getAttribute("data-id");
        Object.keys(activeNodes[nodeId].connectSvg).forEach((v) => {
            activeNodes[nodeId].disconnect(activeNodes[v]);
        })

    } ev.preventDefault();
})

function download(content, fileName, contentType) {
    var a = document.createElement("a");
    var file = new Blob([content], { type: contentType });
    a.href = URL.createObjectURL(file);
    a.download = fileName;
    a.click();
    a.remove();
}

document.addEventListener("DOMContentLoaded", () => {
    const nodeContainer = document.getElementById("nodeContainer")
    const nodeTemplate = document.getElementById("nodeTemplate").cloneNode(true);
    document.getElementById("nodeTemplate").remove();
    nodeTemplate.id = "";
    alert("Click anywhere to enable audio!")
    activeNodes["OUT"] = new VisibleOutNode(nodeTemplate);
    var x = activeNodes["OUT"].make();
    x.style.left = "1500px";
    x.style.top = "500px";
    nodeContainer.appendChild(x);

    var ndbtn = document.getElementById("addNode")
    var ndsl = document.getElementById("addNodeSelect");
    document.getElementById("save").addEventListener("click", () => {
        var json = serializeAllNodes();
        download(JSON.stringify(json), "preset.json", "text/plain")
    })

    document.getElementById("load").addEventListener("change", (ldev) => {
        if (ldev.target.files.length > 0) {
            new Response(ldev.target.files[0]).json().then((v) => {
                if (!connectorSvg) connectorSvg = document.getElementById("connector")
                var connection = connectorSvg.cloneNode(true);
                deserializeAllNodes(v.nodes, nodeTemplate, audioCtx, connection, connectorSvg.parentElement, nodeContainer)
            })
        }
    })

    ndbtn.addEventListener("click", () => {
        if (!audioCtx) audioCtx = new AudioContext();
        var uuid = Math.random().toString(36);
        switch (ndsl.value) {
            case "oscillator":
                activeNodes[uuid] = new VisibleOscillatorNode(uuid, nodeTemplate, audioCtx)
                nodeContainer.appendChild(activeNodes[uuid].make());
                break;
            case "gain":
                activeNodes[uuid] = new VisibleGainNode(uuid, nodeTemplate, audioCtx)
                nodeContainer.appendChild(activeNodes[uuid].make());
                break;
            case "envelope":
                activeNodes[uuid] = new VisibleEnvelopeNode(uuid, nodeTemplate, audioCtx)
                nodeContainer.appendChild(activeNodes[uuid].make())
                break;
            case "trn":
                activeNodes[uuid] = new TimedRepeatVisibleNode(uuid, nodeTemplate, audioCtx)
                nodeContainer.appendChild(activeNodes[uuid].make())
                break;
            case "filter":
                activeNodes[uuid] = new VisibleFilterNode(uuid, nodeTemplate, audioCtx)
                nodeContainer.appendChild(activeNodes[uuid].make())
                break;
            case "bpm":
                activeNodes[uuid] = new VisibleBPMNode(uuid, nodeTemplate, audioCtx)
                nodeContainer.appendChild(activeNodes[uuid].make())
                break;
            case "cell":
                activeNodes[uuid] = new VisibleCellNode(uuid, nodeTemplate, audioCtx)
                nodeContainer.appendChild(activeNodes[uuid].make())
                break;
            case "delay":
                activeNodes[uuid] = new VisibleDelayNode(uuid, nodeTemplate, audioCtx)
                nodeContainer.appendChild(activeNodes[uuid].make())
                break;
            case "noise":
                activeNodes[uuid] = new VisibleWhiteNoiseNode(uuid, nodeTemplate, audioCtx)
                nodeContainer.appendChild(activeNodes[uuid].make())
                break;
            case "file":
                activeNodes[uuid] = new VisibleAudioFileNode(uuid, nodeTemplate, audioCtx);
                nodeContainer.append(activeNodes[uuid].make())
                break;
            case "convolver":
                activeNodes[uuid] = new VisibleConvolverNode(uuid, nodeTemplate, audioCtx);
                nodeContainer.appendChild(activeNodes[uuid].make())
                break;
            case "compressor":
                activeNodes[uuid] = new VisibleCompressorNode(uuid, nodeTemplate, audioCtx);
                nodeContainer.appendChild(activeNodes[uuid].make())
                break;
            case "waveshaper":
                activeNodes[uuid] = new VisibleWaveshaperNode(uuid, nodeTemplate, audioCtx);
                nodeContainer.appendChild(activeNodes[uuid].make())
                break;
            case "sequence":
                activeNodes[uuid] = new VisibleSequenceNode(uuid, nodeTemplate, audioCtx);
                nodeContainer.appendChild(activeNodes[uuid].make())
                break;
            case "msequence":
                activeNodes[uuid] = new VisibleMultiSequenceNode(uuid, nodeTemplate, audioCtx);
                nodeContainer.appendChild(activeNodes[uuid].make())
                break
            case "dummy":
                activeNodes[uuid] = new DummyTimingNode(uuid, nodeTemplate, audioCtx);
                nodeContainer.appendChild(activeNodes[uuid].make())
                break;
            case "bdummy":
                activeNodes[uuid] = new VisibleDummyBeatNode(uuid, nodeTemplate, audioCtx);
                nodeContainer.appendChild(activeNodes[uuid].make())
                break;
            case "recorder":
                activeNodes[uuid] = new VisibleRecordingNode(uuid, nodeTemplate, audioCtx);
                nodeContainer.appendChild(activeNodes[uuid].make())
                break;
            case "chance":
                activeNodes[uuid] = new VisibleChanceNode(uuid, nodeTemplate, audioCtx);
                nodeContainer.appendChild(activeNodes[uuid].make());
                break;
            case "transient":
                activeNodes[uuid] = new VisibleTransientAnalyserNode(uuid, nodeTemplate, audioCtx);
                nodeContainer.appendChild(activeNodes[uuid].make())
                break;
            default:
                break;
        }
    })
})
