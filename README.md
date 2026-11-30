

# hi :) 

this is nodesynth, a visual node based synthesizer built in vanilla javascript using the web audio apis! 

this is a fun side project not really meant for being a full "daw", but my hopes are that you can make some pretty neat noises in it, maybe even sample those for a full song. it *technically* has the capability to make a full song with drums, bass, and a melody at the moment because of pitch shifting, but that would mean so many cell nodes. so many.

# instructions

## basics

the only way to make sound in nodesynth so far is with an Oscillator Node, so go ahead and add one of those. then click the top bar to start dragging and click again to stop dragging it somewhere. 

if you click the circle on the right of the node, you start connecting it to another node. click the circle on the left of another node to connect them.

![Oscillator and audio out](/images/Pasted%20image%2020261130014351.png)

BUT! if you just connect an oscillator directly to an Audio Out you will end out with a wave that never ends.....

so, add an envelope node, attach the oscillator to the envelope, envelope to the audio out, and hit play! a little pluck will play :) you can play with the attack and release as you like. 

### AN ENVELOPE ALWAYS COMES AFTER AN OSCILLATOR.

![Basic pluck](/images/Pasted%20image%2020261130014446.png)

## looping
you probably dont wan't to manually play the note each time, or atleast not manually play every oscillator. to loop things according to a grid you need two nodes; a **bpm** node and a **cell** node. 

the bpm node establishes what bpm and resolution your using. resolution just means how many steps are played per beat. this means that 140bpm with 1 resolution is the same as 35bpm with 4 resolution.

the cell node tells when in the beat to play. if you have a resolution of 4 and bpm of 35, each cell can be offset by either 0, 1, 2, or 3. this is the equivalent of a 4/4 grid in 140 bpm.

![looping](/images/Pasted%20image%2020261130015107.png)
*this shows a 140bpm loop with a sawtooth on the first beat and sine wave on the third, both with the same envelope.*

## other nodes
### gain
the gain node does what it say, applies gain to the signal! calculates as a percentage so values can be from **0-1**. the gain node lets you put in numbers above 1 because i think its important that you can blow out the sound engine <333 it makes some cool noises somtimes
### filter
the filter node lets you apply one of the following filters to the signal
- `allpass` - an all pass filter (used to make phaser / flanger if ya know what ya doing!)
- `bandpass` - band pass filter
- `highpass` - high pass filter
- `highshelf` - high shelf filter
- `lowpass` - low pass filter
- `lowshelf` - low shelf filter
- `notch` - notch filter
- `peaking` - peak filter (opposite of notch)

the `frequency` and `q` attributes control the respective `frequency` and `resonance` of the filter.

![looping](/images/Pasted%20image%2020261130020014.png)
*a sawtooth and sine pluck going into a bandpass filter at 1400hz with a Q of 14*
### timed repeat
timed repeats allow for offbeat repeated elements. the `Interval` controls the delay in milliseconds between hits. **Each hit interval is controlled independently, meaning intervals don't play simultaneously.** this lets you put things really offbeat if youre trying to experiment with sound design.

### delay
delay delays the signal by a specific time (*in seconds*). this means that if you're just using a delay going to an audio out, you probably won't get your desired effect. luckily, in nodesynth you can create **feedback loops** :)

![looping](/images/Pasted%20image%2020261130020900.png)
*a pluck going into a delay feedback loop, 100ms delay, where each iteration the sound gets 0.6x quieter*

## advanced

here is where i talk about **data channels**. fancy name for getting things other than sound from nodes. let's say i wanted the output of an envelope to modulate the frequency of an oscillator, going from 440hz to 0hz. this would be like a pitch envelope in a wavetable synth. the way i would do this is by typing the following into the frequency input of the oscillator

`)NODE_ID/440`

here the `)` means "data channel 0". each data channel has a symbol, and that symbol corresponds to the symbol above that number on the keyboard! so data channel 0 is `)`, data channel one is `!` etc.

`NODE_ID` needs to be replaced with the Node ID of the envelope node you want to modulate the oscillator's pitch. the only way to find that information out right now is by using inspect element, selecting the node and finding the `data-id` attribute. the screenshot below shows you how to do that

`/440` means "multiply the output of the envelope by 440", so when the envelope is at max it is `1*440=440` and when the envelope reaches 0 the frequeny becomes `0*440=0`, making a pitch drop.

### firefox

![sd](/images/Pasted%20image%2020261130021518.png)
*Right click, inspect element, click this button*

![asd](/images/Pasted%20image%2020261130021542.png)
*Click on any part of the node that you want to find the ID of*

![asd](/images/Pasted%20image%2020261130021701.png)
*Find the data-id of that node, double click it and copy the whole thing starting from 0.*

Currently, only two nodes use data channels, and the each only have one
### BPM Node
- `0` / `)` - Broadcasts the delay, in seconds between each beat. Useful for Delay Time

### Envelope Node
- `0` / `)` - Broadcasts the current amplitude of the envelope, as a number between 0 and 1. An oscillator MUST be playing the envelope for it to process where in the envelope it is.


# Contributing
feel free to contribute :) below is a list of features i wanna work on. the codes a bit of a mess but its pretty readable. try and use the same architecture and not change it too massively unless otherwise stated in the planned features!!

# NO GENERATIVE AI WAS USED IN THE PROGRAMMING OF THIS PROJECT. CONTRIBUTORS ARE FORBIDDEN FROM USING AI GENERATED CODE AS PART OF THEIR CONTRIBUTION. ALL CONTRIBUTIONS WITH SUSPECTED AI CODE WILL BE REJECTED.
who the fuck is claude brah 😂😂😂😂
# Features (Planned & Current)
- [x] Basic Nodes
- [x] Filter Node
- [x] Delay Node
- [x] Envelope Modulation
- [ ] Frequency Modulation
- [ ] White Noise
	- [ ] Extrapolate code from OscillatorNode to create a generic PlayableVisibleAudioNode class for noise, oscillators, audio files, etc. 
- [ ] WaveShaper Node
- [ ] Convolver Node
- [ ] Compressor Node
- [ ] LFO Node
- [ ] Sound File Node
- [ ] Sequencer Node
- [ ] Custom Node API
- [ ] Clone Button
- [ ] UI Redesign
- [ ] ADSR Envelope not just AR

# Known Bugs
- The lines are fucked i know
- Sometimes when you disconnect or delete stuff the entire audio engine stops working bc of a thrown error
- you shouldnt be able to delete the audio out really?
- audio fucks when you tab out, need it to pause really.