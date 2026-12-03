---
title: Kill your Configuration Management
date: 2023-02-05
summary: Why Configuration Management is an anti-pattern, and what to do instead
youtube_id: 1zGaTE2AmsU
youtube_title: Intelligent Drum & Bass - Selected Works (1994-2000)
---

Working in IT Operations for nearly two decades, I haven't seen many transformational practices. We mostly re-learn the same lessons people've been learning since IT became a thing.

But I've seen one or two new ideas really make an impact. One of those ideas is a bit of a hot take - the idea that

***Configuration Management is an anti-pattern***.

There's quite a bit to explain here, so this article's a little long. But it does provide practical advice on how to proceed.

<hr />

## The System Breaks

When you maintain a system, eventually you have to change the system. And you may notice that change makes the system fail.

Investigation shows the system wasn't running the way it was intended. Something changed. Configuration, software versions, or something else that is just different from the last time you knew it was working.

You want it back to the working state. So you think:

> "We should have some software to constantly fix this system's state!"

## The Old Solution

To fix the system's state, [Configuration Management](https://en.wikipedia.org/wiki/Configuration_management) was born.

*CM* tools have been around for a long time, and I've used lots of 'em. CFengine2, Puppet, Ansible, even some horrifying *Hewlett Packard* enterprise monstrosities. Even taken a stab at making some myself.

*CM* works on **declared or desired state**: you **declare** what you want, and the tool makes it happen. State isn't correct anymore? Don't worry; the tool will make it right. It'll "fix"  the system to match what you **declared** you wanted.

Seems logical... If the state is wrong, we need to fix it... right? And "**declaring**" the state seems simpler than *describing every single operation needed* to get back to the "good state".

But there's a problem here. A problem so fundamental, it negates the usefulness of CM itself.

## The State Is Always Changing

If a system is operating nominally, and it never changes, it shouldn't break down. ........ Right?

The thing is: the state *is always changing*.

* ***The passage of TIME*** will break your system.

  * As a ticking digital clock increments the seconds since the Unix epoch, the integer, double, float, long, long long, and other data types, will eventually overflow in memory. This will reset the time, wreaking havoc on something you can't imagine.
  * Drifting time across inaccurate clocks plays havoc with distributed systems.
  * Time zone updates, leap years/days/seconds, etc can take down entire ISPs and software products.
* ***Software changes*** will break your system.

  * Allocation / deallocation of memory
  * Network connections starting/stopping/timing out
  * Input being taken, processed, generating output
  * Disks being written to.
  * Features added, bugs fixed (introducing new behavior)
* ***Computer parts*** degrade over time.

  * *Hard drives* die.
  * *SSDs* get corruption.
  * *PC fans* get clogged with dust.
  * *Capacitors* blow up.
  * *Cosmic rays shooting through the universe* flip bits in RAM, causing memory corruption.

Eventually your system *will* change, and then break, in ways you don't expect. Can't fight entropy, man.

..... But that seems like an argument *for* CM, right?

## Fixing State Ain't Easy

What we really need is something to continuously fix all this mutating, drifting state. Right?
But it's not as cut and dry as "just fix the state".

To start using CM, you write a config file, which itself is instructing CM to call a library of functions. These function calls, and the config's options, "configure" what you want to happen.

> "Make *this file* have *XYZ* permission."
>
> "Put *that file* over *there*".
>
> "Make sure *the other* package is installed."

Which seems fine at first. It's just a few lines. Pretty easy.

But the more complex the system is, the more "configuration" you have to write. And writing it starts to get more and more complex. And that's because this "configuration" is in reality a form of *code*, called [Low-code development](https://en.wikipedia.org/wiki/Low-code_development_platform).

Because it's "code", it has the same properties code does. The syntax, grammar, etc, sure. But also it comes with *bugs*.

You write it to do one thing. Then you run it, and it does a different, problematic thing. Now you have bugs in your system - introduced by *the tool you're using to fix system bugs*.

So this "configuration" (read: *source code*) needs to be tested. Now you need a test system to try it out before bugs land in production.

Eventually you spend way more time working on this "code" than you do on more productive tasks. You could've manually fixed the system a dozen times by now. And if the "code" gets too complex, you end up hiring specialists familiar with "the language" and "orchestration tools", so someone else can spend their time maintaining, running, and troubleshooting this CM thing.

> *CM hasn't bought you much over a regular programmer writing custom code. Difference is, "real" programming is more challenging. The CM tool comes bundled with pre-written, tested, portable, purpose-built functions.*
>
> *If you're maintaining lots of different systems, the CM tool is better than custom code. But in many cases, the result isn't much different from writing your own solution from scratch.*

## Thinking Outside the Box

So, to recap:

* System state is always changing
* Changing makes it break down
* *CM* is code we write to try continuously fixing the state
* Writing, testing, running code is a PITA

Well that's a pain. And for many, they just accept that pain, and go on with life.

But wouldn't it be nice if we *didn't have to accept it*? If we *didn't* have to wrestle with fixing the system constantly?

## Buzzwords To The Rescue

What if.... we *freeze* the system's state, *exactly* how we want it to run?
Then, any time the system went wonky, we could zap the good state back in place, and "reboot" back to normalcy.

The idea goes like this:

1. When you build a system, make its components [immutable](https://en.wikipedia.org/wiki/Immutable_object), or unchanging.
2. When the system's working well, save the system state as a *versioned artifact*.
3. When the system *isn't* working well, you destroy & re-create the system using the *versioned artifact*.
4. Now the system starts up, and is in the same state as when it was working well.

No configuration. No constant fixing. No bugs. Snapshot -> Destroy -> Re-create -> Done.

It's called [immutable infrastructure](https://chadfowler.com/articles/trash-your-servers-and-burn-your-code.html).

This has a lot to do with the [Cattle vs Pets](http://cloudscaling.com/blog/cloud-computing/the-history-of-pets-vs-cattle/) analogy. Treat your systems as cattle and it's easy to quickly replace them.

> (Pets vs Cattle analogy: Servers treated like *pets* will stick around for a long time, but require constant feeding, care, emergency visits to the vet.
> What you want is *cattle*: interchangeable, nameless livestock, easily replaced on a whim.
> Sorry, cattle... 😢)

*Immutable Infrastructure* isn't a new idea. The term is [over 10 years old](https://www.oreilly.com/radar/an-introduction-to-immutable-infrastructure/). We used [Norton Ghost back in 2002](https://softpanorama.org/Windows/Ghosting/ghost_history.shtml) to do the same thing, and `dd` on Unix before that.

Even without VMs, a bunch of bare-metal servers can have identical configuration, restored from an *artifact* every time they reboot, network configuration provided on-the-fly from BOOTP/DHCP, remote hands from IPMI, commands executed over SSH, immutable artifacts installed via RPM.

## Benefits Of Immutable Infrastructure

What you gain:

- ***Fewer failures!*** No more failures from bugs in the *CM* code. No more "failed to apply configuration" due to the configuration being applied *after* a new instance is started.
- No more obscure *CM* tools to learn and maintain.
- No more DSL to decipher, and code to maintain.
- No more "fixing" state; the state is what it is and it doesn't change.
- Simpler operations, easier recovery: If it fails, just launch a new one and kill the old one.
- More reliable operations. Very little chance of something going wrong. Almost the only thing to fail is if the *artifact* is missing, or a new copy of the system won't start.

This goes for containers, software packages, software configuration, etc. All of it can be saved and restored from a known good state.

And the best part is: **you aren't writing and testing and debugging code anymore**.
All you're doing is restoring to a known good state.

With **Immutable Infrastructure** you can reduce your staff, reduce System complexity, increase System reliability, make changes more frequently (& with confidence), and reduce your overall cost.

<hr />

## Ok, How Do I Actually Do This?

*Immutable Infrastructure* is a category of practice. Different situations will have different ways to implement it.

Here's some guidelines:

1. **Build artifacts, test them, version them, deploy them;** **roll back to last known good artifact.**

   1. **Build the artifact once.** Trying to re-build every deploy/rollback will (one day) end with a failed build. Then you can't deploy or roll back, until you fix the build, which could take a *loooong time*. Building *once* lets you re-use the same build a million times; no worry about a breaking build.
   2. **Test and validate the artifact.** You can take your time testing it, because you're not deploying yet. A successful test means it's *validated*.
   3. **Give the validated artifact a version number.** Doesn't matter what the version is. It just signifies *"We tested this, it worked, this can be deployed/rolled-back."*
   4. **Deploy the artifact.**
   5. **Check the deployment works.** You'll use health-checks, smoke-tests, synthetic tests, etc, to confirm. If it works, record the successful deployment. If it *doesn't* work...
   6. **Roll back to the last successfully-deployed version.**
2. **Don't persist changes.**

   1. A change made to a system during operation musn't be persisted into the next restart of the system. It may seem like a good idea at first, because it's useful to keep modifications that work.
   2. The problem is when that persisted change breaks the system. Changes that persist but are *not* immutable artifacts will carry bugs that will break the system, regardless how many times you re-deploy or roll-back.
   3. If the system depends on persisted changes, put the change in the immutable artifact. That way you can safely roll back to the last stable system + change.
3. **The environment is an artifact.**

   1. The *environment* is everything that changes between deployments; environment variables, credentials, regions/zones, IP addresses/hostnames, cluster namespaces, etc.
   2. If you built your system to work in one region/zone, snapshotted it, and try to deploy that in a different region/zone, it might not work!
   3. If the *environment* changes, test the system with those changes. Keep track of the *environment* along with your *artifact*. If a failure occurs, but the *artifact* hasn't changed, it's likely due to the *environment* changing.
4. **Tailor the deployment to the system.**

   1. Different systems require different deployment methods. Some might need persistent disks; some might need each copy of the system replaced one at a time; some might need a Blue/Green replacement; etc.

<hr />

## Examples

First let's look at some Configuration Management examples.

### VM configuration management

  - **Deploying WordPress on a Linux VM with [Puppet](https://www.puppet.com/)**
    1. Deploy a Puppet server and set it up to serve files.
    2. Make some Puppet configs that will install Linux packages, configure the OS, set up a start-up script for your app, run your app, and restart it when it stops.
    3. Make some Puppet configs that will install a specific version of your app and create its config files, and edit the aforementioned startup script to override memory settings.
    4. Also add Puppet configs to configure logrotate so your app doesn't fill up the disk.
    5. Create an autoscaling group to deploy an instance for your app. Configure it to pass the configuration needed to pull the right Puppet configs, including any keys or other auto info needed for the Puppet server.
    6. Deploy instance and wait for Puppet to download & install packages, configure the OS, configure the app, and start the app.
    7. Three months later: fix the logrotate Puppet configs once your disks fill up and stop the app from working (or restarting)
    8. Three months later: fix the app-start Puppet configs to detect a corrupted RPM database once Puppet fails to reload your app's configs because the Puppet agent is hung because it can't refresh packages because the RPM database index got corrupted.

  - **To rollback:**
    1. Update the Puppet configs to pin a new version of the app
    2. Issue a command over SSH to reload puppet on the instances (or wait 15 minutes and hope it happens automatically)
    3. Puppet agent on the host pulls the new version of your app and configuration
    4. Login to the host when the app doesn't start and find out that the new version of your app depends on new OS packages.
    5. Edit Puppet configs to install newer dependencies with the newer version of the app.
    6. Issue command to reload puppet on the instances.
    7. Wait for the box to finish installing new packages, pull new version of your app, and run it.


### Container configuration management

  - **Deploying your app as a container with Puppet**
    1. Do everything above that you did for the VM, but add the Docker OS package.
    2. When the VM runs out of disk space from Docker's cache filling it up, login to the host and manually clear the cache.
    3. Edit the Puppet configs to add a cron job to periodically clear out the Docker cache.
    4. Run Puppet agent update on the host to apply the cron job changes.

<hr />

That was a bit complicated. How about with Immutable Infrastructure?

### VM immutable infrastructure

  -  **A Linux VM has WordPress running. Your site currently works.**
    1. Create an autoscaling group.
    2. Snapshot the VM using [Packer](https://www.packer.io/).
    3. Update the autoscaling group to use the AMI of the snapshot you just made.
    4. Refresh the instances on the autoscaling group.

  - **If the server has a problem:** refresh the autoscaling instances. You'll have a brand new instance that works the same as the first one.

  - **Rollback is the same as deployment:**
    1. Update the autoscaling group with the AMI of the previous snapshot.
    2. Refresh the instances on the autoscaling group.

### Container immutable infrastructure

  - **Deploying your app as a container.**
    1. Create a load balancer.
    2. Create a Docker container containing your application code and a web server.
    3. Test your code in this container.
    4. Deploy this container to a container orchestrator, like Kubernetes, Nomad, or AWS ECS.
    5. Point the load balancer at the deployed container.
    6. If the app ever fails or has an issue, just start a new container, pass the traffic to the new container, and kill the old container.

  - **Rollback is the same as deployment:**
    1. Deploy a new container using the last tagged container image
    2. Point the load balancer at the new container
    3. Kill the old container


<hr />


## The Results

Now, you might say that a lot of the ease of using *Immutable Infrastructure* was the orchestration software (an autoscaling group, a container orchestrator). And that's true! Those systems abstract away, and automate, simple operations (starting/stopping VMs/containers).

**We didn't have to learn a DSL of code, maintain a *CM*, or troubleshoot mysterious failures of pet servers. Cost and complexity's gone down; reliability's gone up.**

<hr />

## The Elephant in the Room

*Immutable Infrastructure* is a transformational way to operate systems. It provides stability, security, peace of mind, lowers cost, and makes automation simpler.

But not everyone has adopted the practice. The old CM ways still linger, even in some modern systems.

Cloud Computing often seems like a panacea. But every cloud vendor has actually failed to adopt *Immutable Infrastructure* in their designs.

### Take AWS For Example

They developed a service called [AWS S3](https://en.wikipedia.org/wiki/Amazon_S3), which purports to be a simple way to store and retrieve blobs of data using an API. It sounds like a great idea; unlimited storage, high performance, and a consistent control interface? What's not to love! I mean, APIs!!!

But the thing is, AWS S3 is not immutable. It may seem like it because you can control it using an API. But an API is just an interface, the way file i/o is an interface, or a network protocol, or a GUI.

An API doesn't mean the system's state is immutable. You can change hundreds of different properties in an AWS S3 bucket, but there's no way to take an Immutable Artifact of a bucket, in a specific state, and re-apply it when its state changes.

### Where That Leads

In order to deal with those problems, tools like Terraform came about, and were called "Cloud Orchestrators" (because it sounds cooler than "Cloud Configuration Management Tools"). Terraform was built to create an AWS S3 bucket, check its state, and try to re-apply the old state if it changes.

But this introduces some familiar problems. We have to write code again, and maintain a tool. When we run the tool, sometimes it doesn't work or causes unknown bugs, and we have to fix it while the system is broken.

And what's worse is, Terraform won't try to apply the correct system state if it's been changed by anything other than Terraform itself. So it's actually less useful than the older CM tools at doing what we want: fixing the system's state.

### Where We Are Now

Most cloud services today are not immutable. The tools we use to deal with this are *worse* than CM tools.

Only the developers of cloud systems can solve this dilemma. They must design their Systems to enable Immutable operations, as they do on VMs, Containers, etc. Until then, we have the same problems we had with CM, just with different names.

The tools we need to fix these issues mostly don't exist yet. They require a lot of engineering power, and it's very hard to move an entire industry in the right direction. Hopefully the Cloud Computing industry can learn the right lessons and move away from stateful, difficult to manage services, for the benefit of its users and society in general.
