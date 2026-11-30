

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
    kCodedAttributes.forEach((attr) => attr.tick());
    requestAnimationFrame(updateKCodes);
}
requestAnimationFrame(updateKCodes);




class VisibleNodeAttribute {
    constructor(title, defaultValue, audioParam, ctx) {
        this.title = title;
        this.defaultValue = defaultValue;
        this.audioParam = audioParam;
        this.ctx = ctx;
        this.isKCoded = false;
        this.kCodeConfig = null;
        this.modGain = null; 
        this.id = Math.random().toString(36).substring(2);
    }

    handleChange(value) {
        this.value = value;
        var kCodes = ")!\"£$%^&*(";
        if (!value) {
            this.disableKCode();
            return;
        }

        const strVal = String(value);
        if (kCodes.indexOf(strVal.substring(0, 1)) !== -1) {
            var channel = kCodes.indexOf(strVal.substring(0, 1));
            var ab = strVal.substring(1).split("/");
            var nodeId = ab[0];
            var exDat = ab.length > 1 && ab[1] !== "" ? parseFloat(ab[1]) : 1;

            this.disableKCode(); 
            this.isKCoded = true;
            this.kCodeConfig = { channel, nodeId, multiplier: exDat };

            const node = activeNodes[nodeId];
            const modNode = node && typeof node.getModulationNode === "function"
                ? node.getModulationNode(channel)
                : null;

            if (modNode && this.audioParam instanceof AudioParam) {
                this.audioParam.setValueAtTime(0, this.ctx.currentTime);
                this.modGain = this.ctx.createGain();
                this.modGain.gain.value = exDat;
                modNode.connect(this.modGain);
                this.modGain.connect(this.audioParam);
            } else {
                kCodedAttributes.add(this);
                this.tick();
            }
        } else {
            this.disableKCode();
            if (!isNaN(parseFloat(value))) {
                this.audioParam.setTargetAtTime(parseFloat(value), this.ctx.currentTime, 0.0001);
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
            } catch (e) {}
            this.modGain = null;
        }
    }

    tick() {
        if (!this.isKCoded || !this.kCodeConfig) return;
        const { channel, nodeId, multiplier } = this.kCodeConfig;
        const node = activeNodes[nodeId];

        if (node && typeof node.getDataChannel === "function") {
            const rawVal = node.getDataChannel(channel, this.audioParam, multiplier);
            if (rawVal !== null && !isNaN(rawVal)) {
                this.audioParam.setTargetAtTime(rawVal * multiplier, this.ctx.currentTime, 0.005);
            }
        }
    }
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

    }

    onChangedAttribute(attributeIndex, v) {
        this.attributes[attributeIndex].handleChange(v);
    }

    cleanup() { }

    make() {
        this.templateInstance = this.template.cloneNode(true);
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
            currentAttributeHtml.querySelector(".node-attr-title").textContent = attribute.title;
            currentAttributeHtml.querySelector(".node-attr-input").value = attribute.defaultValue;
            currentAttributeHtml.querySelector("input").addEventListener("change", (ev) => this.onChangedAttribute(i, ev.target.value))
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
        ctx.createBiquadFilter().type = ""
    }

    getDataChannel(n, author, exDat) {
        return null;
    }

    cleanup() {
        if (!this.audioNode) return;
        this.audioNode.disconnect();
        Object.entries(this.connectSvg).forEach((v) => {
            v[1].remove();
        })
        Object.values(activeNodes).forEach((v) => {
            try {
                if (v.audioNode) v.audioNode.disconnect(this.audioNode);
            } catch (error) {
                console.log("not connected to node");
            }
        })
        try {

            this.audioNode.stop()
        } catch (error) {
            console.log("audionode already stopped or does not need stopping.")
        }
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
            console.log(e);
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


class VisibleOscillatorNode extends VisibleAudioNode {
    /**
     * 
     * @param {*} id 
     * @param {*} template 
     * @param {AudioContext} ctx 
     */
    constructor(id, template, ctx) {
        super(id, "Oscillator Node", true, true, template, ctx)
        this.started = false;
        this.audioNode = this.initOscillator(false)
    }

    connect(svg, other) {
        if(!(other instanceof VisibleOscillatorNode))
            return super.connect(svg, other);

        this.connectSvg[other.id] = svg;
        svg.setAttribute("data-from", this.id)
        svg.setAttribute("data-to", other.id)
        this.audioNode.connect(other.audioNode.frequency)
        return true;
    }

    make() {
        var t = super.make()
        const playBtn = document.createElement("button")
        playBtn.textContent = "Play"
        var b = t.querySelector(".node-main-body")
        b.appendChild(playBtn);
        playBtn.addEventListener("click", () => {
            this.oneShot();
        })
        return t;
    }

    initOscillator(nowEnvelope) {
        var an = this.ctx.createOscillator();
        if (this.attributes.length < 2) this.attributes = [
            new VisibleNodeAttribute("Frequency", 440, an.frequency, this.ctx),
            new OscillatorShapeAttribute("Type", "sine", this.ctx, an),
            new VisibleNodeAttribute("Detune", 0, an.detune, this.ctx)
        ]
        else {
            this.attributes[0].audioParam = an.frequency;
            this.attributes[0].handleChange(this.attributes[0].value);
            this.attributes[1].oscillator = an
            this.attributes[1].handleChange(this.attributes[1].value)
            this.attributes[2].audioParam = an.detune
            this.attributes[2].handleChange(this.attributes[2].value)
        }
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
                    v.now(offsetStacking)
                    offsetStacking += v.getOffset();
                })
            }
            else if (activeNodes[v].audioNode) {
                if(activeNodes[v].audioNode instanceof OscillatorNode)
                    an.connect(activeNodes[v].audioNode.frequency);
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
        var osc = this.initOscillator(true)
        osc.start()
        osc.stop(this.ctx.currentTime + 12);
        setTimeout(() => {
            osc.disconnect()
        }, 1000 * 12);
    }

    start() {
        this.started = !this.started
        if (this.started) {
            this.initOscillator();
            this.audioNode.start()
        } else {
            this.audioNode.stop()
        }
    }
}

class TimedRepeatVisibleNode extends VisibleAudioNode {
    constructor(id, template, ctx) {
        super(id, "Timed Repeat Node", false, true, template, ctx)
        this.attributes = [
            new PlayerNodeAttribute("Interval", 500, (v) => {
                Object.entries(this.timeouts).forEach((tm) => {
                    clearTimeout(tm[1]);
                    var n = this.makeInterval(activeNodes[tm[0]]);
                    if (n)
                        this.timeouts[tm[1]] = n;
                })
            })
        ]
        this.timeouts = {}
    }

    getModulationNode(n) {
        return null;
    }



    connect(svg, other) {
        if (!other instanceof VisibleOscillatorNode) return false;
        this.connectSvg[other.id] = svg;
        svg.setAttribute("data-from", this.id)
        svg.setAttribute("data-to", other.id)
        svg.addEventListener("click", (ev) => {
            var svgId = svg.getAttribute("data-to", other.id);
            ev.target.remove();
            this.connectSvg[svgId] = null
            clearTimeout(this.timeouts[svgId])
            this.timeouts[svgId] = null;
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

class VisibleCellNode extends VisibleAudioNode {
    constructor(id, template, ctx) {
        super(id, "Cell", true, true, template, ctx)
        this.offset = 0;
        this.attributes = [
            new PlayerNodeAttribute("Offset", 0, (v) => {
                this.offset = v;
            })
        ]
        this.oscillators = []
    }

    connect(svg, other) {
        if (!other instanceof OscillatorNode) return false;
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


class VisibleBPMNode extends VisibleAudioNode {
    constructor(id, template, ctx) {
        super(id, "BPM Node", false, true, template, ctx)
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
                return this.beat % 4;
        }
    }

    computeDelay() {
        return Math.floor((60 / this.attributes[0].value) * (1000 / this.attributes[1].value))
    }

    /**
     * 
     * @param {DOMHighResTimeStamp} ts 
     */
    initLoop(ts) {
        var delay = this.computeDelay();
        var beatTime = this.startOffset + delay * this.beat;
        if (ts > beatTime) {
            this.cells.forEach((v) => v.beat(this.attributes[1].value, this.beat))
            this.beat++;
        }
        window.requestAnimationFrame((ts) => this.initLoop(ts))
    }

    connect(svg, other) {
        if (!other instanceof VisibleCellNode) return false;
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
            this.audioParam.exponentialRampToValueAtTime(this.gain, playtime, 0.0001);
        }
    }

    getOffset() {
        return parseFloat(this.value);
    }

    constructor(title, defaultValue, audioParam, ctx, gain, an, isLast) {
        super(title, defaultValue, audioParam, ctx)
        this.gain = gain;
        this.value = defaultValue;
        this.an = an;
        this.isLast = isLast
        console.log(this.gain)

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

        this.cvSource = this.ctx.createConstantSource();
        this.cvSource.offset.value = 1;
        this.cvSource.start();

        this.cvGain = this.ctx.createGain();
        this.cvGain.gain.value = 0;
        this.cvSource.connect(this.cvGain);

        this.ctx = ctx;
        this.isKCoded = false;
        this.attributes = [
            new EnvelopeAttribute("Attack (s)", 0.05, this.audioNode.gain, ctx, 1, this.audioNode, false),
            new EnvelopeAttribute("Release (s)", 0.15, this.audioNode.gain, ctx, 0.0001, this.audioNode, true)
        ]
        this.modifyingAudioParams = []

    }

    getModulationNode(n) {
        if (n === 0) return this.cvGain;
        return null;
    }


    triggerCV() {
        const attack = parseFloat(this.attributes[0].value) || 0.0001;
        const release = parseFloat(this.attributes[1].value) || 0.0001;
        const now = this.ctx.currentTime;

        this.cvGain.gain.cancelScheduledValues(now);
        this.cvGain.gain.setValueAtTime(0.0001, now);
        this.cvGain.gain.exponentialRampToValueAtTime(1, now + attack);
        this.cvGain.gain.exponentialRampToValueAtTime(0.0001, now + attack + release);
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
            new EnvelopeAttribute("Attack ms", this.attributes[0].value, this.audioNode.gain, this.ctx, 1, this.audioNode, false),
            new EnvelopeAttribute("Release ms", this.attributes[1].value, this.audioNode.gain, this.ctx, 0.0001, this.audioNode, true)
        ]

    }

    connect(svg, other) {
        if (other instanceof VisibleOscillatorNode) {
            alert("Envelopes must come after oscillators.");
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
    }
}

class VisibleDelayNode extends VisibleAudioNode {

    constructor(id, template, ctx) {
        super(id, "Delay Node", true, true, template, ctx);
        this.audioNode = this.ctx.createDelay()
        this.audioNode.delayTime = 0.1
        this.attributes = [
            new VisibleNodeAttribute("Delay", 0.1, this.audioNode.delayTime, ctx)
        ]
    }
}







var heldNode = null;
var heldOffset = { x: 0, y: 0 }


var heldConnector = null;
var connectorSvg = null;




document.addEventListener("mousemove", (ev) => {
    if (heldNode) {
        heldNode.style.left = (ev.clientX - heldOffset.x) + "px"
        heldNode.style.top = (ev.clientY - heldOffset.y) + "px"
    }
    if (heldConnector) {
        connectorSvg.setAttribute("x2", ev.clientX)
        connectorSvg.setAttribute("y2", ev.clientY)
    }
})



document.addEventListener("click", (ev) => {


    if (heldNode) {
        var nodeId = heldNode.getAttribute("data-id")
        Object.values(activeNodes[nodeId].connectSvg).forEach((v) => {
            v.setAttribute("x1", parseFloat(heldNode.style.left.replace("px", "")))
            v.setAttribute("y1", parseFloat(heldNode.style.top.replace("px", "")))
        })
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
    if (ev.target.classList.contains("node-out-btn")) {
        const nd = ev.target.parentElement.parentElement.parentElement;
        const nodeId = nd.getAttribute("data-id");
        Object.entries(activeNodes[nodeId].connectSvg).forEach((v) => {
            v[1].remove()
        })
        activeNodes[nodeId].connectSvg = {}
        if(activeNodes[nodeId].connections) activeNodes[nodeId].connections = []
        activeNodes[nodeId].audioNode.disconnect();
    } ev.preventDefault();
})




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
            default:
                break;
        }
    })
})
